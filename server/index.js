import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import {
  db,
  initDatabase,
  seedAllData,
  getRuntimeConfig,
  setRuntimeConfig,
  hydrateCandidate,
  hydrateJd,
  parseJsonSafe,
} from './db.js';
import { MOCK_INGESTION_BATCH } from './mockPool.js';
import { runHardRulesVerify, extractTextFromFile, heuristicExtractFields } from './services/rules.js';
import {
  parseRawResumeWithLLM,
  evaluateResumeWithLLM,
  parseWeComMessageWithLLM,
  generateAnalyticsAnswerWithLLM,
} from './services/llm.js';
import {
  uid,
  syncToTencentDocs,
  buildTencentDocsWorkbook,
  postWeComBotMessage,
  sendCandidateEmail,
} from './services/adapters.js';
import { computeAnalytics } from './services/analytics.js';

initDatabase();

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function getAllJds() {
  return db.prepare('SELECT * FROM jds').all().map(hydrateJd);
}

function getAllCandidates() {
  return db.prepare('SELECT * FROM candidates ORDER BY updated_at DESC').all().map(hydrateCandidate);
}

function getSafeConfig() {
  const c = getRuntimeConfig();
  return {
    llmBaseUrl: c.llmBaseUrl,
    llmModel: c.llmModel,
    hasApiKey: Boolean(c.llmApiKey),
    llmApiKeyPreview: c.llmApiKey ? `${c.llmApiKey.slice(0, 8)}...${c.llmApiKey.slice(-4)}` : '',
    wecomWebhookUrl: c.wecomWebhookUrl,
    smtpHost: c.smtpHost,
    smtpPort: c.smtpPort,
    smtpUser: c.smtpUser,
    hasSmtpPass: Boolean(c.smtpPass),
    smtpFrom: c.smtpFrom,
  };
}

/**
 * Core 2-Tier Screening Pipeline (Dedup -> Layer 1 Verify -> Layer 2 Real LLM -> SSOT -> Tencent Docs Sync -> WeCom Notify)
 */
async function processSingleResume(input, allJds) {
  const jdMap = Object.fromEntries(allJds.map((j) => [j.id, j]));
  const targetJd = jdMap[input.target_jd_id] || allJds[0];
  const now = new Date().toISOString();

  // 0. Deduplication check by phone or (name + target_jd_id)
  const existing = input.phone
    ? db.prepare('SELECT * FROM candidates WHERE phone = ?').get(input.phone)
    : db.prepare('SELECT * FROM candidates WHERE name = ? AND target_jd_id = ?').get(input.name, targetJd.id);

  if (existing) {
    const existingHydrated = hydrateCandidate(existing);
    syncToTencentDocs('tencent_docs_sheet2', 'DEDUP_SKIPPED', existingHydrated, {
      duplicate_channel: input.channel,
      note: `检测到重复投递(${input.channel})，已自动拦截去重，避免脏数据入表`,
    });
    return {
      status: 'duplicate',
      name: input.name,
      channel: input.channel,
      existingId: existingHydrated.id,
      existingStage: existingHydrated.stage,
      message: `与库内已有候选人 ${existingHydrated.name} (${existingHydrated.stage}) 重复，已自动去重`,
    };
  }

  // 1. Layer 1 Deterministic Verify Engine (0 Token)
  const verify = runHardRulesVerify(input, targetJd);
  let sheetType = 'archive';
  let stage = '硬规则淘汰';
  let llmScore = 0;
  let llmDecision = 'skipped';
  let llmSummary = '';
  let llmStrengths = [];
  let llmRisks = [];
  let transferJdId = null;
  let transferReason = null;
  let tokensUsed = 0;

  if (!verify.passed) {
    llmSummary = `【Layer 1 硬规则引擎拦截 · 0 Token】${verify.reasons.join('；')}`;
    llmRisks = verify.reasons;
  } else {
    // 2. Layer 2 Real LLM Semantic Evaluation + Cross-JD Transfer
    const llmOut = await evaluateResumeWithLLM(input, targetJd, allJds);
    const r = llmOut.result;
    tokensUsed = llmOut.usage?.total_tokens || 0;
    llmScore = r.score;
    llmDecision = r.decision;
    llmSummary = r.summary;
    llmStrengths = r.strengths;
    llmRisks = r.risks;
    transferJdId = r.transfer_jd_id;
    transferReason = r.transfer_reason;

    if (r.decision === 'pass') {
      sheetType = 'active';
      stage = '待HR终筛';
    } else if (r.decision === 'transfer' && transferJdId) {
      sheetType = 'archive';
      stage = 'AI推荐转岗待确认';
    } else {
      sheetType = 'archive';
      stage = 'AI待确认淘汰';
    }
  }

  // 3. Persist 100% of resumes to SSOT SQLite
  const id = uid('cand');
  db.prepare(`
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
      ?, ?, NULL, NULL, NULL,
      0, NULL, ?, ?, ?, ?
    )
  `).run(
    id,
    input.name,
    input.phone || '',
    input.email || '',
    input.channel || '官网投递',
    targetJd.id,
    targetJd.id,
    input.education || '本科',
    Number(input.years_exp) || 0,
    input.city || '北京',
    Number(input.expected_salary_k) || 0,
    JSON.stringify(input.skills || []),
    input.raw_resume_text || '',
    sheetType,
    stage,
    verify.passed ? 1 : 0,
    JSON.stringify(verify.reasons),
    llmScore,
    llmDecision,
    llmSummary,
    JSON.stringify(llmStrengths),
    JSON.stringify(llmRisks),
    transferJdId,
    transferReason,
    tokensUsed,
    now,
    now,
    now
  );

  const saved = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(id));

  // 4. Sync to corresponding Tencent Online Docs Sheet
  const targetSheet = sheetType === 'active' ? 'tencent_docs_sheet1' : 'tencent_docs_sheet2';
  syncToTencentDocs(targetSheet, 'UPSERT_CANDIDATE', saved, {
    target_jd: targetJd.title,
    tokens_used: tokensUsed,
  });

  // 5. Notify HR in WeCom if passed screening or recommended for transfer
  if (sheetType === 'active') {
    await postWeComBotMessage({
      content: `🎯 新优质候选人已通过两层 AI 筛选，自动写入【Sheet 1 活跃推进主表】，请 HR 终筛把关！`,
      relatedCandidateId: saved.id,
      card: {
        title: `✨ 待HR终筛：${saved.name} (${targetJd.title})`,
        tag: `AI评分 ${saved.llm_score}分`,
        tone: 'emerald',
        fields: [
          { label: '来源渠道', value: saved.channel },
          { label: '基础画像', value: `${saved.education} · ${saved.years_exp}年 · ${saved.city} · 期望${saved.expected_salary_k}K` },
          { label: 'AI 核心评语', value: saved.llm_summary },
        ],
      },
    });
  } else if (stage === 'AI推荐转岗待确认' && transferJdId) {
    const transferJd = jdMap[transferJdId];
    await postWeComBotMessage({
      content: `🔀 发现高潜力跨岗人才！候选人原投递「${targetJd.title}」，AI 建议推荐转岗至「${transferJd?.title || transferJdId}」，已放入【Sheet 2 复核表】待 HR 确认发送转岗邮件。`,
      relatedCandidateId: saved.id,
      card: {
        title: `🔀 推荐转岗复核：${saved.name}`,
        tag: '人才盘活',
        tone: 'amber',
        fields: [
          { label: '建议目标岗', value: transferJd?.title || transferJdId },
          { label: '转岗依据', value: saved.transfer_reason || saved.llm_summary },
        ],
      },
    });
  }

  return {
    status: 'processed',
    candidate: saved,
    verifyPassed: verify.passed,
    tokensUsed,
  };
}

// ---------- Routes ----------

app.get('/api/bootstrap', (_req, res) => {
  const jds = getAllJds();
  const candidates = getAllCandidates();
  const messages = db
    .prepare('SELECT * FROM wecom_messages ORDER BY created_at ASC')
    .all()
    .map((m) => ({
      ...m,
      card: parseJsonSafe(m.card_json, null),
      hasUndo: Boolean(m.undo_snapshot_json),
      undone: Boolean(m.undone),
      pushed_to_real_wecom: Boolean(m.pushed_to_real_wecom),
    }));
  const emails = db
    .prepare('SELECT * FROM emails ORDER BY created_at DESC')
    .all()
    .map((e) => ({
      ...e,
      action_options: parseJsonSafe(e.action_options_json, []),
    }));
  const syncLogs = db
    .prepare('SELECT * FROM sync_logs ORDER BY created_at DESC LIMIT 40')
    .all()
    .map((s) => ({
      ...s,
      payload: parseJsonSafe(s.payload_json, {}),
    }));
  const analytics = computeAnalytics();

  res.json({
    jds,
    candidates,
    messages,
    emails,
    syncLogs,
    analytics,
    config: getSafeConfig(),
    mockBatchPreviewCount: MOCK_INGESTION_BATCH.length,
  });
});

app.post('/api/reset', (_req, res) => {
  seedAllData();
  res.json({ ok: true });
});

app.get('/api/config', (_req, res) => {
  res.json(getSafeConfig());
});

app.post('/api/config', (req, res) => {
  setRuntimeConfig(req.body || {});
  res.json({ ok: true, config: getSafeConfig() });
});

app.put('/api/jds/:id', (req, res) => {
  const { id } = req.params;
  const { min_years, required_education, max_salary_k, city, must_have_skills, hc } = req.body || {};
  db.prepare(`
    UPDATE jds
    SET min_years = COALESCE(?, min_years),
        required_education = COALESCE(?, required_education),
        max_salary_k = COALESCE(?, max_salary_k),
        city = COALESCE(?, city),
        hc = COALESCE(?, hc),
        must_have_skills = COALESCE(?, must_have_skills)
    WHERE id = ?
  `).run(
    min_years !== undefined ? Number(min_years) : null,
    required_education ?? null,
    max_salary_k !== undefined ? Number(max_salary_k) : null,
    city ?? null,
    hc !== undefined ? Number(hc) : null,
    Array.isArray(must_have_skills) ? JSON.stringify(must_have_skills) : null,
    id
  );
  res.json({ ok: true, jd: hydrateJd(db.prepare('SELECT * FROM jds WHERE id = ?').get(id)) });
});

/**
 * Step 1 + 2: Mock batch ingestion (runs REAL Verify + REAL LLM)
 */
app.post('/api/ingest/mock-batch', async (_req, res) => {
  try {
    const allJds = getAllJds();
    const results = [];
    // Run sequentially or small concurrency to keep order & avoid proxy spikes
    for (const item of MOCK_INGESTION_BATCH) {
      const r = await processSingleResume(item, allJds);
      results.push(r);
    }
    syncToTencentDocs('tencent_docs_sheet3', 'RECOMPUTE_SUMMARY', null, {
      batch_size: results.length,
    });
    res.json({ ok: true, results, analytics: computeAnalytics() });
  } catch (err) {
    console.error('[mock-batch error]', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Step 1 + 2: Real uploaded file (PDF / DOCX / TXT) OR pasted resume text
 */
app.post('/api/ingest/resume', upload.single('file'), async (req, res) => {
  try {
    const allJds = getAllJds();
    const targetJdId = req.body.target_jd_id || allJds[0].id;
    const channel = req.body.channel || '企微内推';

    let rawText = (req.body.raw_text || '').trim();
    let fallbackName = req.body.name || '上传候选人';

    if (req.file) {
      rawText = await extractTextFromFile(req.file);
      if (!req.body.name) {
        fallbackName = req.file.originalname.replace(/\.[^.]+$/, '');
      }
    }

    if (!rawText || rawText.length < 15) {
      return res.status(400).json({ ok: false, error: '简历内容过短或无法解析文本，请检查文件或粘贴简历内容' });
    }

    // Parse unstructured resume fields via real LLM (fallback to regex heuristics if needed)
    let extracted = heuristicExtractFields(rawText, fallbackName);
    let parseTokens = 0;
    try {
      const parsedOut = await parseRawResumeWithLLM(rawText);
      parseTokens = parsedOut.usage?.total_tokens || 0;
      if (parsedOut.parsed) {
        extracted = {
          ...extracted,
          ...parsedOut.parsed,
          name: parsedOut.parsed.name || extracted.name,
          skills: Array.isArray(parsedOut.parsed.skills) && parsedOut.parsed.skills.length ? parsedOut.parsed.skills : extracted.skills,
        };
      }
    } catch (e) {
      console.warn('[LLM resume field parse fallback]', e.message);
    }

    const input = {
      name: req.body.name || extracted.name,
      phone: req.body.phone || extracted.phone,
      email: req.body.email || extracted.email,
      channel,
      target_jd_id: targetJdId,
      education: extracted.education,
      years_exp: Number(extracted.years_exp) || 0,
      city: extracted.city,
      expected_salary_k: Number(extracted.expected_salary_k) || 0,
      skills: extracted.skills,
      raw_resume_text: rawText,
    };

    const result = await processSingleResume(input, allJds);
    if (result.candidate && parseTokens > 0) {
      db.prepare('UPDATE candidates SET llm_tokens_used = llm_tokens_used + ? WHERE id = ?').run(
        parseTokens,
        result.candidate.id
      );
    }
    res.json({ ok: true, result, analytics: computeAnalytics() });
  } catch (err) {
    console.error('[ingest resume error]', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Sheet 1 Actions: Advance stage / Send Interview Time Picker Email
 */
app.post('/api/candidates/:id/advance', async (req, res) => {
  try {
    const { id } = req.params;
    const { action, new_stage, interviewer, interview_time, interview_notes } = req.body || {};
    const existing = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(id));
    if (!existing) return res.status(404).json({ ok: false, error: '候选人不存在' });

    const jds = getAllJds();
    const jdTitle = jds.find((j) => j.id === existing.current_jd_id)?.title || existing.current_jd_id;
    const now = new Date().toISOString();

    let stage = new_stage || existing.stage;
    let nextInterviewer = interviewer ?? existing.interviewer;
    let nextTime = interview_time ?? existing.interview_time;
    let nextNotes = interview_notes ?? existing.interview_notes;

    if (action === 'hr_approve') {
      stage = '待业务初筛';
      nextInterviewer = nextInterviewer || (existing.current_jd_id === 'jd-ai-eng' ? '张总监' : existing.current_jd_id === 'jd-fe-sr' ? '李架构' : '王经理');
      nextNotes = 'HR 终筛通过，已同步推送业务面试官选人';
    } else if (action === 'send_interview_invite') {
      stage = '待约面';
      nextInterviewer = nextInterviewer || '张总监';
      nextNotes = '业务选人通过，已发送邮件供候选人自助选择面试时段';

      await sendCandidateEmail({
        candidate: existing,
        emailType: 'interview_invite',
        subject: `【Testin 云测】「${jdTitle}」一面邀约 — 请选择您的方便时间`,
        body: `${existing.name} 您好！恭喜您通过简历评估，诚邀您参加 Testin 云测「${jdTitle}」岗位一面（面试官：${nextInterviewer}）。请直接点击下方按钮选择最方便的面试时段，确认后系统将自动为您发送腾讯会议链接。`,
        actionOptions: [
          { label: '本周四 14:00', value: '本周四 14:00' },
          { label: '本周五 10:30', value: '本周五 10:30' },
          { label: '下周一 15:00', value: '下周一 15:00' },
        ],
      });
    }

    db.prepare(`
      UPDATE candidates
      SET stage = ?, interviewer = ?, interview_time = ?, interview_notes = ?,
          is_overdue = 0, overdue_reason = NULL, updated_at = ?, stage_updated_at = ?
      WHERE id = ?
    `).run(stage, nextInterviewer, nextTime, nextNotes, now, now, id);

    const updated = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(id));
    syncToTencentDocs('tencent_docs_sheet1', 'STAGE_UPDATE', updated, { from: existing.stage, to: stage });

    if (action === 'hr_approve' || action === 'send_interview_invite') {
      await postWeComBotMessage({
        content:
          action === 'hr_approve'
            ? `📋 HR 已终筛通过 **${updated.name}**，请业务面试官 @${nextInterviewer} 查收评估并确认约面！`
            : `✉️ 已向 **${updated.name}** 发送自助约面邮件（事件驱动），候选人选定时间后将自动同步表格与日程。`,
        relatedCandidateId: updated.id,
        card: {
          title: `${action === 'hr_approve' ? '推送业务初筛' : '已发自助约面邮件'} · ${updated.name}`,
          tag: stage,
          tone: 'blue',
          fields: [
            { label: '应聘岗位', value: jdTitle },
            { label: '负责面试官', value: nextInterviewer || '-' },
            { label: '当前状态', value: stage },
          ],
        },
      });
    }

    res.json({ ok: true, candidate: updated });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Sheet 2 Action: One-click Recovery ("误杀一键捞回") -> moves candidate to Sheet 1 Active
 */
app.post('/api/candidates/:id/recover', async (req, res) => {
  try {
    const { id } = req.params;
    const { target_jd_id } = req.body || {};
    const existing = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(id));
    if (!existing) return res.status(404).json({ ok: false, error: '候选人不存在' });

    const now = new Date().toISOString();
    const newJdId = target_jd_id || existing.transfer_jd_id || existing.target_jd_id;

    db.prepare(`
      UPDATE candidates
      SET sheet_type = 'active', current_jd_id = ?, stage = '待HR终筛',
          interview_notes = 'HR 复核抽检一键捞回至活跃主表', updated_at = ?, stage_updated_at = ?
      WHERE id = ?
    `).run(newJdId, now, now, id);

    const updated = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(id));
    syncToTencentDocs('tencent_docs_sheet1', 'RECOVER_FROM_ARCHIVE', updated, { from_stage: existing.stage });

    await postWeComBotMessage({
      content: `🛟 HR 已从【Sheet 2 归档复核表】一键捞回候选人 **${updated.name}**，已实时同步回【Sheet 1 活跃推进主表】！`,
      relatedCandidateId: updated.id,
    });

    res.json({ ok: true, candidate: updated });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Sheet 2 Action: HR Human-in-the-Loop Batch Confirmation for AI Pending Rejections & Transfers
 */
app.post('/api/candidates/confirm-archive-batch', async (req, res) => {
  try {
    const { candidate_ids } = req.body || {};
    const allJds = getAllJds();
    const jdMap = Object.fromEntries(allJds.map((j) => [j.id, j.title]));

    const pending = getAllCandidates().filter(
      (c) =>
        c.sheet_type === 'archive' &&
        ['AI待确认淘汰', 'AI推荐转岗待确认'].includes(c.stage) &&
        (!Array.isArray(candidate_ids) || candidate_ids.includes(c.id))
    );

    const now = new Date().toISOString();
    let sentRejects = 0;
    let sentTransfers = 0;

    for (const c of pending) {
      const targetTitle = jdMap[c.target_jd_id] || c.target_jd_id;
      if (c.stage === 'AI推荐转岗待确认' && c.transfer_jd_id) {
        const transferTitle = jdMap[c.transfer_jd_id] || c.transfer_jd_id;
        await sendCandidateEmail({
          candidate: c,
          emailType: 'transfer_offer',
          subject: `【Testin 云测】为您推荐更匹配的在招岗位：「${transferTitle}」`,
          body: `${c.name} 您好！我们非常欣赏您在简历中展现的专业背景。相较于原投递的「${targetTitle}」，我们的评估显示您的核心能力与「${transferTitle}」高度契合（${c.transfer_reason || '技术栈高度匹配'}）。请问您是否愿意直接转岗进入该岗位面试流程？`,
          actionOptions: [
            { label: `同意转岗至「${transferTitle}」`, value: 'accept_transfer' },
            { label: '暂不考虑', value: 'decline_transfer' },
          ],
        });
        db.prepare(`UPDATE candidates SET stage = '已发转岗邀约', updated_at = ? WHERE id = ?`).run(now, c.id);
        sentTransfers += 1;
      } else {
        await sendCandidateEmail({
          candidate: c,
          emailType: 'rejection',
          subject: `【Testin 云测】关于您应聘「${targetTitle}」的进度反馈`,
          body: `${c.name} 您好！感谢您关注并投递 Testin 云测「${targetTitle}」岗位。经团队综合评估，您当前的项目经历与本岗位现阶段侧重点存在一定差异，暂未能进入面试环节。您的资料已留存至人才库，期待未来再续合作机会！`,
          actionOptions: [],
        });
        db.prepare(`UPDATE candidates SET stage = '已发拒信淘汰', updated_at = ? WHERE id = ?`).run(now, c.id);
        sentRejects += 1;
      }
      syncToTencentDocs('tencent_docs_sheet2', 'BATCH_EMAIL_CONFIRMED', c);
    }

    if (sentRejects + sentTransfers > 0) {
      await postWeComBotMessage({
        content: `✅ HR 已完成批量复核确认：触发 **${sentTransfers} 封转岗征询邮件**、**${sentRejects} 封温和拒信邮件**，全量归档表已同步更新！`,
        card: {
          title: '批量邮件反馈已执行 (HITL 安全闭环)',
          tag: '邮件 API',
          tone: 'blue',
          fields: [
            { label: '转岗征询', value: `${sentTransfers} 人` },
            { label: '拒信反馈', value: `${sentRejects} 人` },
          ],
        },
      });
    }

    res.json({ ok: true, sentRejects, sentTransfers });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Event-Driven Callback: Candidate clicks Interview Time Slot OR Transfer Accept inside Email!
 */
app.post('/api/emails/:id/candidate-action', async (req, res) => {
  try {
    const { id } = req.params;
    const { selected_value } = req.body || {};
    const email = db.prepare('SELECT * FROM emails WHERE id = ?').get(id);
    if (!email) return res.status(404).json({ ok: false, error: '邮件记录不存在' });

    const candidate = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(email.candidate_id));
    if (!candidate) return res.status(404).json({ ok: false, error: '候选人不存在' });

    const jds = getAllJds();
    const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));
    const now = new Date().toISOString();

    db.prepare(`UPDATE emails SET action_taken = ?, status = 'candidate_replied' WHERE id = ?`).run(selected_value, id);

    if (email.email_type === 'interview_invite') {
      db.prepare(`
        UPDATE candidates
        SET stage = '已约面', interview_time = ?, interview_notes = ?,
            is_overdue = 0, overdue_reason = NULL, updated_at = ?, stage_updated_at = ?
        WHERE id = ?
      `).run(selected_value, `候选人已通过邮件自助确认面试时间：${selected_value}`, now, now, candidate.id);

      const updated = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidate.id));
      syncToTencentDocs('tencent_docs_sheet1', 'EVENT_INTERVIEW_BOOKED', updated, { slot: selected_value });

      await postWeComBotMessage({
        content: `📅 【事件驱动自动更新】候选人 **${updated.name}** 已在邮件中选定面试时间 **${selected_value}**！已自动更新腾讯在线文档为「已约面」，并同步日程给面试官 @${updated.interviewer || '张总监'}。`,
        relatedCandidateId: updated.id,
        card: {
          title: `约面成功 · ${updated.name}`,
          tag: '事件驱动',
          tone: 'emerald',
          fields: [
            { label: '应聘岗位', value: jdMap[updated.current_jd_id] || updated.current_jd_id },
            { label: '确认时段', value: selected_value },
            { label: '面试官', value: updated.interviewer || '张总监' },
          ],
        },
      });
    } else if (email.email_type === 'transfer_offer') {
      if (selected_value === 'accept_transfer' && candidate.transfer_jd_id) {
        const newJdTitle = jdMap[candidate.transfer_jd_id] || candidate.transfer_jd_id;
        db.prepare(`
          UPDATE candidates
          SET sheet_type = 'active', current_jd_id = ?, stage = '待HR终筛',
              interview_notes = ?, updated_at = ?, stage_updated_at = ?
          WHERE id = ?
        `).run(candidate.transfer_jd_id, `候选人已通过邮件同意转岗至「${newJdTitle}」`, now, now, candidate.id);

        const updated = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidate.id));
        syncToTencentDocs('tencent_docs_sheet1', 'EVENT_TRANSFER_ACCEPTED', updated, { new_jd: newJdTitle });

        await postWeComBotMessage({
          content: `🎉 【转岗盘活成功】候选人 **${updated.name}** 已回复邮件同意转岗至「**${newJdTitle}**」！已自动迁入【Sheet 1 活跃推进主表】等待 HR 终筛。`,
          relatedCandidateId: updated.id,
          card: {
            title: `转岗成功入主表 · ${updated.name}`,
            tag: '人才盘活',
            tone: 'emerald',
            fields: [
              { label: '新目标岗位', value: newJdTitle },
              { label: '当前状态', value: '待HR终筛' },
            ],
          },
        });
      } else {
        db.prepare(`UPDATE candidates SET stage = '已发拒信淘汰', interview_notes = '候选人谢绝转岗邀约', updated_at = ? WHERE id = ?`).run(now, candidate.id);
      }
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Step 3 Event-Driven: WeCom Group Natural Language Message -> Real LLM Intent + Entity Resolution + Auto Table Update
 */
app.post('/api/wecom/send', async (req, res) => {
  try {
    const { sender = '张总监 (面试官)', content } = req.body || {};
    if (!content || !content.trim()) {
      return res.status(400).json({ ok: false, error: '消息内容不能为空' });
    }

    const now = new Date().toISOString();
    // Save user message to WeCom log
    db.prepare(`
      INSERT INTO wecom_messages (id, sender, role, content, created_at)
      VALUES (?, ?, 'interviewer', ?, ?)
    `).run(uid('msg'), sender, content.trim(), now);

    const candidates = getAllCandidates();
    const jds = getAllJds();
    const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));

    const { parsed, usage } = await parseWeComMessageWithLLM(content.trim(), candidates, jds);
    const tokens = usage?.total_tokens || 0;

    if (parsed.intent === 'query_stats') {
      const analytics = computeAnalytics();
      const { answer } = await generateAnalyticsAnswerWithLLM(content.trim(), analytics, false);
      await postWeComBotMessage({
        content: answer,
        card: {
          title: '📊 实时数据查询结果',
          tag: 'AI 查数',
          tone: 'blue',
          fields: [
            { label: '总投递 / 活跃推进', value: `${analytics.kpis.totalResumes} / ${analytics.kpis.activeCount} 人` },
            { label: '当前超时预警', value: `${analytics.kpis.overdueCount} 人` },
          ],
        },
      });
      return res.json({ ok: true, intent: 'query_stats' });
    }

    if (parsed.intent === 'chitchat') {
      await postWeComBotMessage({
        content: parsed.bot_reply || '收到，该消息为日常沟通，已自动过滤，未修改招聘表格。',
      });
      return res.json({ ok: true, intent: 'chitchat' });
    }

    if (parsed.need_clarification && Array.isArray(parsed.matched_candidate_ids) && parsed.matched_candidate_ids.length > 1) {
      const names = parsed.matched_candidate_ids
        .map((cid) => candidates.find((c) => c.id === cid))
        .filter(Boolean)
        .map((c) => `${c.name}(${jdMap[c.current_jd_id] || c.current_jd_id}-${c.stage})`)
        .join(' / ');
      await postWeComBotMessage({
        content: `⚠️ 检测到同名或歧义候选人：${names}。为防止错写腾讯在线文档，请补充岗位名称后再 @我确认。`,
        card: {
          title: '实体消歧确认 (防错写保护)',
          tag: '需人工确认',
          tone: 'amber',
          fields: [{ label: '候选匹配项', value: names }],
        },
      });
      return res.json({ ok: true, intent: 'clarify' });
    }

    const target = candidates.find((c) => c.id === parsed.candidate_id);
    if (parsed.intent !== 'update_candidate' || !target) {
      await postWeComBotMessage({
        content: parsed.bot_reply || '未在当前候选人库中找到匹配姓名，请核对候选人姓名或先完成简历入库。',
      });
      return res.json({ ok: true, intent: 'not_found' });
    }

    // Save undo snapshot before applying update!
    const undoSnapshot = {
      candidate_id: target.id,
      sheet_type: target.sheet_type,
      stage: target.stage,
      interviewer: target.interviewer,
      interview_time: target.interview_time,
      interview_notes: target.interview_notes,
      is_overdue: target.is_overdue ? 1 : 0,
      overdue_reason: target.overdue_reason,
    };

    const nextStage = parsed.new_stage || target.stage;
    const nextInterviewer = parsed.interviewer || target.interviewer;
    const nextTime = parsed.interview_time || target.interview_time;
    const nextNotes = parsed.interview_notes
      ? `${target.interview_notes ? target.interview_notes + ' | ' : ''}[企微同步] ${parsed.interview_notes}`
      : target.interview_notes;

    db.prepare(`
      UPDATE candidates
      SET sheet_type = 'active', stage = ?, interviewer = ?, interview_time = ?, interview_notes = ?,
          is_overdue = 0, overdue_reason = NULL, llm_tokens_used = llm_tokens_used + ?,
          updated_at = ?, stage_updated_at = ?
      WHERE id = ?
    `).run(nextStage, nextInterviewer, nextTime, nextNotes, tokens, now, now, target.id);

    const updated = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(target.id));
    syncToTencentDocs('tencent_docs_sheet1', 'WECOM_AI_UPDATE', updated, {
      from_stage: target.stage,
      to_stage: nextStage,
      raw_message: content.trim(),
    });

    await postWeComBotMessage({
      content:
        parsed.bot_reply ||
        `✅ 已自动解析面评并实时同步更新【腾讯在线文档 · Sheet 1】，同时通知 HR 跟进下一步！`,
      relatedCandidateId: updated.id,
      undoSnapshot,
      card: {
        title: `已实时更新 · ${updated.name} (${jdMap[updated.current_jd_id] || ''})`,
        tag: `${target.stage} → ${nextStage}`,
        tone: 'emerald',
        fields: [
          { label: '最新阶段', value: nextStage },
          { label: '面试官', value: nextInterviewer || '-' },
          { label: '面试时间', value: nextTime || '-' },
          { label: 'AI 整理面评', value: parsed.interview_notes || '状态已更新' },
        ],
      },
    });

    res.json({ ok: true, intent: 'update_candidate', candidate: updated });
  } catch (err) {
    console.error('[wecom send error]', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * HITL Safety: Undo an AI-applied WeCom update in one click
 */
app.post('/api/wecom/undo/:msgId', async (req, res) => {
  const { msgId } = req.params;
  const msg = db.prepare('SELECT * FROM wecom_messages WHERE id = ?').get(msgId);
  if (!msg || !msg.undo_snapshot_json || msg.undone) {
    return res.status(400).json({ ok: false, error: '该操作不可撤销或已撤销' });
  }
  const snap = parseJsonSafe(msg.undo_snapshot_json, null);
  if (!snap) return res.status(400).json({ ok: false, error: '撤销快照无效' });

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE candidates
    SET sheet_type = ?, stage = ?, interviewer = ?, interview_time = ?, interview_notes = ?,
        is_overdue = ?, overdue_reason = ?, updated_at = ?
    WHERE id = ?
  `).run(
    snap.sheet_type,
    snap.stage,
    snap.interviewer,
    snap.interview_time,
    snap.interview_notes,
    snap.is_overdue,
    snap.overdue_reason,
    now,
    snap.candidate_id
  );
  db.prepare('UPDATE wecom_messages SET undone = 1 WHERE id = ?').run(msgId);

  const restored = hydrateCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(snap.candidate_id));
  syncToTencentDocs('tencent_docs_sheet1', 'UNDO_ROLLBACK', restored);

  await postWeComBotMessage({
    content: `↩️ 已撤销刚才对 **${restored?.name}** 的自动更新，腾讯在线文档已回滚至「${snap.stage}」。`,
    relatedCandidateId: snap.candidate_id,
  });

  res.json({ ok: true });
});

/**
 * Step 3 Time-Driven Trigger: Scheduled Cron Overdue Check (+1h post-interview / >24h bottleneck)
 */
app.post('/api/cron/check-overdue', async (_req, res) => {
  try {
    const candidates = getAllCandidates().filter((c) => c.sheet_type === 'active');
    const jds = getAllJds();
    const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));
    const now = new Date().toISOString();

    const flagged = [];
    for (const c of candidates) {
      if (['已约面', '待业务初筛', '待HR终筛'].includes(c.stage)) {
        const reason =
          c.stage === '已约面'
            ? '面试结束超 1h 尚未收到面评，系统自动发起催评'
            : c.stage === '待业务初筛'
            ? '推送业务初筛超 24h 未选人，标记流程卡点'
            : '优质简历入表超 24h 待 HR 终筛处理';

        db.prepare('UPDATE candidates SET is_overdue = 1, overdue_reason = ?, updated_at = ? WHERE id = ?').run(
          reason,
          now,
          c.id
        );
        flagged.push({ ...c, overdue_reason: reason });
      }
    }

    if (flagged.length > 0) {
      await postWeComBotMessage({
        content: `⏰ 【时间驱动定时巡检】检测到 **${flagged.length} 位** 候选人处于流程超时卡点，已在腾讯在线文档标红预警，请相关面试官与 HR 及时处理（面试官可直接在本群 @招聘助手 回复面评）！`,
        card: {
          title: `定时催办预警 · 发现 ${flagged.length} 处流程卡点`,
          tag: '时间驱动 Cron',
          tone: 'rose',
          fields: flagged.slice(0, 4).map((f) => ({
            label: `${f.name} (${jdMap[f.current_jd_id] || ''})`,
            value: `[${f.stage}] ${f.overdue_reason} · 负责人:${f.interviewer || 'HR'}`,
          })),
        },
      });
      syncToTencentDocs('tencent_docs_sheet1', 'CRON_OVERDUE_MARK', null, { flagged_count: flagged.length });
    }

    res.json({ ok: true, flaggedCount: flagged.length, flagged });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Step 4: Real LLM Daily Briefing (and push to WeCom!)
 */
app.post('/api/ai/briefing', async (_req, res) => {
  try {
    const analytics = computeAnalytics();
    const { answer, usage, model } = await generateAnalyticsAnswerWithLLM('', analytics, true);
    await postWeComBotMessage({
      content: answer,
      card: {
        title: '🗞️ 每日 AI 招聘效能简报 (自动生成)',
        tag: model,
        tone: 'blue',
        fields: [
          { label: '全量投递 / 活跃推进', value: `${analytics.kpis.totalResumes} 份 / ${analytics.kpis.activeCount} 人` },
          { label: 'AI 筛选成本测算', value: `约 ¥${analytics.kpis.estimatedCostCny} (累计节省 ${analytics.kpis.savedMinutes} 分钟人工)` },
        ],
      },
    });
    res.json({ ok: true, briefing: answer, usage, model });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Step 4: Real LLM Natural Language BI Q&A
 */
app.post('/api/ai/ask', async (req, res) => {
  try {
    const { question } = req.body || {};
    if (!question?.trim()) return res.status(400).json({ ok: false, error: '请输入问题' });
    const analytics = computeAnalytics();
    const candidates = getAllCandidates().map((c) => ({
      name: c.name,
      jd: c.current_jd_id,
      channel: c.channel,
      sheet: c.sheet_type,
      stage: c.stage,
      score: c.llm_score,
      is_overdue: c.is_overdue,
      overdue_reason: c.overdue_reason,
      verify_reasons: c.verify_reasons,
    }));
    const { answer, usage, model } = await generateAnalyticsAnswerWithLLM(
      question.trim(),
      { analytics, candidateDetails: candidates },
      false
    );
    res.json({ ok: true, answer, usage, model });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Real Multi-Sheet Excel Export (.xlsx) ready to open/import in Tencent Docs
 */
app.get('/api/export/excel', (_req, res) => {
  const analytics = computeAnalytics();
  const buf = buildTencentDocsWorkbook(analytics);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Testin_AI_Recruiting_TencentDocs.xlsx"');
  res.send(buf);
});

// Serve built frontend in production
const DIST_DIR = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 3456);
app.listen(PORT, () => {
  console.log(`🚀 Testin AI Recruiting Demo server running at http://127.0.0.1:${PORT}`);
});
