import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import XLSX from 'xlsx';
import { db, getRuntimeConfig, hydrateCandidate, hydrateJd } from '../db.js';

export function uid(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Adapter 1: Tencent Online Docs / SmartSheet Sync Adapter
 * In production, dispatches OpenAPI/Webhook upsert calls to Tencent Docs Enterprise SmartSheet.
 * In Demo, persists full audit sync payloads and provides live real multi-sheet .xlsx export.
 */
export function syncToTencentDocs(targetSheet, action, candidate, extra = {}) {
  const payload = {
    adapter: 'TencentDocsSmartSheetAdapter',
    sheet: targetSheet,
    action,
    timestamp: new Date().toISOString(),
    record: candidate
      ? {
          id: candidate.id,
          name: candidate.name,
          stage: candidate.stage,
          sheet_type: candidate.sheet_type,
          llm_score: candidate.llm_score,
          interviewer: candidate.interviewer,
          interview_time: candidate.interview_time,
        }
      : null,
    ...extra,
  };

  db.prepare(`
    INSERT INTO sync_logs (id, target, action, candidate_id, payload_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'synced', ?)
  `).run(uid('sync'), targetSheet, action, candidate?.id || null, JSON.stringify(payload), new Date().toISOString());

  return payload;
}

/**
 * Build real 3-sheet .xlsx workbook mirroring Tencent Online Docs multi-sheet design
 */
export function buildTencentDocsWorkbook(analytics) {
  const jds = db.prepare('SELECT * FROM jds').all().map(hydrateJd);
  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));
  const candidates = db.prepare('SELECT * FROM candidates ORDER BY updated_at DESC').all().map(hydrateCandidate);

  const activeRows = candidates
    .filter((c) => c.sheet_type === 'active')
    .map((c) => ({
      候选人ID: c.id,
      姓名: c.name,
      投递岗位: jdMap[c.current_jd_id] || c.current_jd_id,
      渠道: c.channel,
      当前阶段: c.stage,
      AI匹配分: c.llm_score,
      学历: c.education,
      年限: `${c.years_exp}年`,
      期望薪资: `${c.expected_salary_k}K`,
      面试官: c.interviewer || '-',
      面试时间: c.interview_time || '-',
      AI评估摘要: c.llm_summary,
      最新面评与备注: c.interview_notes || '-',
      是否超时预警: c.is_overdue ? `⚠️ ${c.overdue_reason || '超时'}` : '正常',
      更新时间: c.updated_at.slice(0, 16).replace('T', ' '),
    }));

  const archiveRows = candidates
    .filter((c) => c.sheet_type === 'archive')
    .map((c) => ({
      候选人ID: c.id,
      姓名: c.name,
      原投递岗位: jdMap[c.target_jd_id] || c.target_jd_id,
      渠道: c.channel,
      归档状态: c.stage,
      拦截层级: c.verify_passed ? 'Layer 2 (LLM语义)' : 'Layer 1 (硬规则0-Token)',
      AI匹配分: c.llm_score,
      推荐转岗: c.transfer_jd_id ? jdMap[c.transfer_jd_id] : '-',
      原因详情: !c.verify_passed ? c.verify_reasons.join('; ') : (c.transfer_reason || c.llm_summary),
      更新时间: c.updated_at.slice(0, 16).replace('T', ' '),
    }));

  const summaryRows = [
    { 指标维度: '总简历投递量 (全量分母)', 数值: analytics.kpis.totalResumes, 说明: '底层中心库100%全量记录' },
    { 指标维度: '硬规则通过数 (Layer 1)', 数值: analytics.kpis.verifyPassed, 说明: '硬规则拦截节省大量Token' },
    { 指标维度: 'AI 筛选进入活跃表 (Sheet 1)', 数值: analytics.kpis.activeCount, 说明: 'HR终筛及后续推进中' },
    { 指标维度: '归档/待复核池 (Sheet 2)', 数值: analytics.kpis.archiveCount, 说明: '支持抽检一键捞回与批量发信' },
    { 指标维度: '推荐转岗盘活人数', 数值: analytics.kpis.transferCount, 说明: '跨JD语义匹配推荐' },
    { 指标维度: '24h 超时卡点预警数', 数值: analytics.kpis.overdueCount, 说明: '时间驱动自动催办' },
    { 指标维度: '累计消耗 Token', 数值: analytics.kpis.totalTokens, 说明: `按生产低价模型测算约 ¥${analytics.kpis.estimatedCostCny}` },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(activeRows.length ? activeRows : [{ 提示: '暂无活跃候选人' }]), 'Sheet1_活跃推进主表');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(archiveRows.length ? archiveRows : [{ 提示: '暂无归档记录' }]), 'Sheet2_筛选归档复核表');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Sheet3_自动统计汇总');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/**
 * Adapter 2: WeCom (企业微信) Bot Adapter
 * Always writes to built-in WeCom simulator; if WECOM_WEBHOOK_URL is set, also pushes real Markdown card to WeCom!
 */
export async function postWeComBotMessage({ content, card = null, relatedCandidateId = null, undoSnapshot = null }) {
  const cfg = getRuntimeConfig();
  let pushedReal = 0;

  if (cfg.wecomWebhookUrl && cfg.wecomWebhookUrl.startsWith('http')) {
    try {
      const mdLines = [];
      if (card?.title) mdLines.push(`### ${card.title}`);
      mdLines.push(content);
      if (Array.isArray(card?.fields)) {
        for (const f of card.fields) {
          mdLines.push(`> **${f.label}**：${f.value}`);
        }
      }
      const resp = await fetch(cfg.wecomWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msgtype: 'markdown',
          markdown: { content: mdLines.join('\n') },
        }),
      });
      if (resp.ok) pushedReal = 1;
    } catch (err) {
      console.warn('[WeCom Webhook Push Failed]', err.message);
    }
  }

  const id = uid('msg');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO wecom_messages (id, sender, role, content, card_json, related_candidate_id, undo_snapshot_json, undone, pushed_to_real_wecom, created_at)
    VALUES (?, 'AI 招聘助手', 'bot', ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id,
    content,
    card ? JSON.stringify(card) : null,
    relatedCandidateId,
    undoSnapshot ? JSON.stringify(undoSnapshot) : null,
    pushedReal,
    now
  );

  if (pushedReal) {
    db.prepare(`
      INSERT INTO sync_logs (id, target, action, candidate_id, payload_json, status, created_at)
      VALUES (?, 'wecom_webhook', 'PUSH_REAL_CARD', ?, ?, 'synced', ?)
    `).run(uid('sync'), relatedCandidateId, JSON.stringify({ title: card?.title, content }), now);
  }

  return { id, pushedReal: Boolean(pushedReal) };
}

/**
 * Adapter 3: Email Dispatch Adapter (SMTP Real Sending + Built-in Interactive Candidate Action Outbox)
 */
export async function sendCandidateEmail({ candidate, emailType, subject, body, actionOptions = [] }) {
  const cfg = getRuntimeConfig();
  let status = 'sent';

  if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass && candidate.email && !candidate.email.endsWith('@example.com')) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort || 465,
        secure: (cfg.smtpPort || 465) === 465,
        auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
      });
      await transporter.sendMail({
        from: cfg.smtpFrom || cfg.smtpUser,
        to: candidate.email,
        subject,
        text: body,
      });
      status = 'real_sent';
    } catch (err) {
      console.warn('[SMTP Send Failed, falling back to simulator]', err.message);
    }
  }

  const id = uid('email');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO emails (id, candidate_id, candidate_name, to_email, email_type, subject, body, action_options_json, action_taken, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(
    id,
    candidate.id,
    candidate.name,
    candidate.email || 'candidate@example.com',
    emailType,
    subject,
    body,
    JSON.stringify(actionOptions),
    status,
    now
  );

  return { id, status };
}
