import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED_JDS, SEED_CANDIDATES } from './mockPool.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'recruiting.db');
export const db = new DatabaseSync(DB_PATH);

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS jds (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      hc INTEGER DEFAULT 1,
      hired_count INTEGER DEFAULT 0,
      city TEXT NOT NULL,
      min_years INTEGER DEFAULT 0,
      required_education TEXT DEFAULT '本科',
      max_salary_k INTEGER DEFAULT 50,
      must_have_skills TEXT DEFAULT '[]',
      description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      channel TEXT DEFAULT '官网投递',
      target_jd_id TEXT NOT NULL,
      current_jd_id TEXT NOT NULL,
      education TEXT DEFAULT '本科',
      years_exp INTEGER DEFAULT 0,
      city TEXT DEFAULT '北京',
      expected_salary_k INTEGER DEFAULT 0,
      skills TEXT DEFAULT '[]',
      raw_resume_text TEXT DEFAULT '',
      sheet_type TEXT NOT NULL DEFAULT 'active',
      stage TEXT NOT NULL DEFAULT '待HR终筛',
      verify_passed INTEGER DEFAULT 1,
      verify_reasons TEXT DEFAULT '[]',
      llm_score INTEGER DEFAULT 0,
      llm_decision TEXT DEFAULT 'skipped',
      llm_summary TEXT DEFAULT '',
      llm_strengths TEXT DEFAULT '[]',
      llm_risks TEXT DEFAULT '[]',
      transfer_jd_id TEXT,
      transfer_reason TEXT,
      interviewer TEXT,
      interview_time TEXT,
      interview_notes TEXT,
      is_overdue INTEGER DEFAULT 0,
      overdue_reason TEXT,
      llm_tokens_used INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      stage_updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wecom_messages (
      id TEXT PRIMARY KEY,
      sender TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      card_json TEXT,
      related_candidate_id TEXT,
      undo_snapshot_json TEXT,
      undone INTEGER DEFAULT 0,
      pushed_to_real_wecom INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emails (
      id TEXT PRIMARY KEY,
      candidate_id TEXT NOT NULL,
      candidate_name TEXT NOT NULL,
      to_email TEXT NOT NULL,
      email_type TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      action_options_json TEXT DEFAULT '[]',
      action_taken TEXT,
      status TEXT DEFAULT 'sent',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id TEXT PRIMARY KEY,
      target TEXT NOT NULL,
      action TEXT NOT NULL,
      candidate_id TEXT,
      payload_json TEXT NOT NULL,
      status TEXT DEFAULT 'synced',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  const jdCount = db.prepare('SELECT COUNT(*) as c FROM jds').get().c;
  if (jdCount === 0) {
    seedAllData();
  }
}

export function seedAllData() {
  db.exec(`
    DELETE FROM sync_logs;
    DELETE FROM emails;
    DELETE FROM wecom_messages;
    DELETE FROM candidates;
    DELETE FROM jds;
  `);

  const insertJd = db.prepare(`
    INSERT INTO jds (id, title, department, hc, hired_count, city, min_years, required_education, max_salary_k, must_have_skills, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const jd of SEED_JDS) {
    insertJd.run(
      jd.id,
      jd.title,
      jd.department,
      jd.hc,
      jd.hired_count,
      jd.city,
      jd.min_years,
      jd.required_education,
      jd.max_salary_k,
      JSON.stringify(jd.must_have_skills),
      jd.description
    );
  }

  const insertCandidate = db.prepare(`
    INSERT INTO candidates (
      id, name, phone, email, channel, target_jd_id, current_jd_id,
      education, years_exp, city, expected_salary_k, skills, raw_resume_text,
      sheet_type, stage, verify_passed, verify_reasons,
      llm_score, llm_decision, llm_summary, llm_strengths, llm_risks,
      transfer_jd_id, transfer_reason, interviewer, interview_time, interview_notes,
      is_overdue, overdue_reason, llm_tokens_used, created_at, updated_at, stage_updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
  `);

  const now = Date.now();
  for (const c of SEED_CANDIDATES) {
    const ts = new Date(now - (c.hours_ago || 2) * 3600 * 1000).toISOString();
    insertCandidate.run(
      c.id,
      c.name,
      c.phone,
      c.email,
      c.channel,
      c.target_jd_id,
      c.current_jd_id,
      c.education,
      c.years_exp,
      c.city,
      c.expected_salary_k,
      JSON.stringify(c.skills),
      c.raw_resume_text,
      c.sheet_type,
      c.stage,
      c.verify_passed,
      JSON.stringify(c.verify_reasons),
      c.llm_score,
      c.llm_decision,
      c.llm_summary,
      JSON.stringify(c.llm_strengths),
      JSON.stringify(c.llm_risks),
      c.transfer_jd_id,
      c.transfer_reason,
      c.interviewer,
      c.interview_time,
      c.interview_notes,
      c.is_overdue,
      c.overdue_reason,
      c.llm_tokens_used,
      ts,
      ts,
      ts
    );
  }

  // Seed initial welcome WeCom messages
  const insertMsg = db.prepare(`
    INSERT INTO wecom_messages (id, sender, role, content, card_json, related_candidate_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertMsg.run(
    'msg-seed-1',
    '招聘协同机器人',
    'bot',
    '已接入中心库与腾讯在线文档多视图同步通道。\n支持直接 @招聘助手 口语汇报面评自动改表，或接收定时超时催办与每日进度简报。',
    JSON.stringify({
      title: '招聘同步通道运行正常',
      tag: '系统通知',
      tone: 'blue',
      fields: [
        { label: '当前活跃推进', value: '5 人 (活跃推进主表)' },
        { label: '已归档/淘汰', value: '2 人 (归档复核表)' },
        { label: '超时预警', value: '2 项待跟进' },
      ],
    }),
    null,
    new Date(now - 3600 * 1000).toISOString()
  );

  // Seed one historical email
  db.prepare(`
    INSERT INTO emails (id, candidate_id, candidate_name, to_email, email_type, subject, body, action_options_json, action_taken, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'email-seed-1',
    'cand-seed-7',
    '钱思语',
    'qiansiyu@example.com',
    'rejection',
    '【Testin 云测】关于您应聘「自动化测试开发工程师」的进度通知',
    '钱思语 您好，非常感谢您投递 Testin 云测「自动化测试开发工程师」岗位。经综合评估，当前岗位更侧重自动化测试框架编码实战经验，暂未能推进至下一阶段。我们已将您的简历存入人才库，后续有更匹配岗位将优先联系您！',
    '[]',
    null,
    'sent',
    new Date(now - 16 * 3600 * 1000).toISOString()
  );

  // Seed one sync log
  db.prepare(`
    INSERT INTO sync_logs (id, target, action, candidate_id, payload_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'sync-seed-1',
    'tencent_docs_sheet1',
    'INIT_SYNC',
    null,
    JSON.stringify({ sheet: 'Sheet 1: 活跃推进主表', synced_rows: 5, mode: 'SSOT -> Tencent SmartSheet' }),
    'synced',
    new Date(now - 3500 * 1000).toISOString()
  );
}

export function getRuntimeConfig() {
  const rows = db.prepare('SELECT key, value FROM app_config').all();
  const overrides = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    llmBaseUrl: overrides.llm_base_url || process.env.LLM_BASE_URL || 'http://127.0.0.1:8317/v1',
    llmApiKey: overrides.llm_api_key || process.env.LLM_API_KEY || '',
    llmModel: overrides.llm_model || process.env.LLM_MODEL || 'gpt-5.6-luna',
    wecomWebhookUrl: overrides.wecom_webhook_url ?? process.env.WECOM_WEBHOOK_URL ?? '',
    smtpHost: overrides.smtp_host ?? process.env.SMTP_HOST ?? '',
    smtpPort: Number(overrides.smtp_port || process.env.SMTP_PORT || 465),
    smtpUser: overrides.smtp_user ?? process.env.SMTP_USER ?? '',
    smtpPass: overrides.smtp_pass ?? process.env.SMTP_PASS ?? '',
    smtpFrom: overrides.smtp_from ?? process.env.SMTP_FROM ?? '',
  };
}

export function setRuntimeConfig(partial) {
  const upsert = db.prepare(`
    INSERT INTO app_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const mapping = {
    llmBaseUrl: 'llm_base_url',
    llmApiKey: 'llm_api_key',
    llmModel: 'llm_model',
    wecomWebhookUrl: 'wecom_webhook_url',
    smtpHost: 'smtp_host',
    smtpPort: 'smtp_port',
    smtpUser: 'smtp_user',
    smtpPass: 'smtp_pass',
    smtpFrom: 'smtp_from',
  };
  for (const [k, dbKey] of Object.entries(mapping)) {
    if (partial[k] !== undefined) {
      upsert.run(dbKey, String(partial[k]));
    }
  }
  return getRuntimeConfig();
}

export function parseJsonSafe(str, fallback = []) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function hydrateJd(row) {
  if (!row) return null;
  return {
    ...row,
    must_have_skills: parseJsonSafe(row.must_have_skills, []),
  };
}

export function hydrateCandidate(row) {
  if (!row) return null;
  return {
    ...row,
    skills: parseJsonSafe(row.skills, []),
    verify_passed: Boolean(row.verify_passed),
    verify_reasons: parseJsonSafe(row.verify_reasons, []),
    llm_strengths: parseJsonSafe(row.llm_strengths, []),
    llm_risks: parseJsonSafe(row.llm_risks, []),
    is_overdue: Boolean(row.is_overdue),
  };
}
