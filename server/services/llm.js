import { getRuntimeConfig } from '../db.js';

function extractJsonObject(text) {
  if (!text) throw new Error('Empty LLM response');
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(candidate.slice(first, last + 1));
    }
    throw new Error(`Failed to parse LLM JSON: ${trimmed.slice(0, 200)}`);
  }
}

export function isMockMode() {
  const cfg = getRuntimeConfig();
  return !cfg.llmApiKey || !cfg.llmApiKey.trim();
}

export async function callLLM({ systemPrompt, userPrompt, temperature = 0.1, expectJson = true }) {
  const cfg = getRuntimeConfig();
  const baseUrl = (cfg.llmBaseUrl || '').replace(/\/+$/, '');
  const url = `${baseUrl}/chat/completions`;

  if (!cfg.llmApiKey) {
    throw new Error('NO_API_KEY');
  }

  const body = {
    model: cfg.llmModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature,
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.llmApiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`LLM API 错误 (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content || '';
  const usage = data?.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

  return {
    content,
    parsed: expectJson ? extractJsonObject(content) : null,
    usage,
    model: data?.model || cfg.llmModel,
  };
}

// ============================================================================
// High-Fidelity Local Mock AI Fallbacks (Active when no API Key is configured)
// ============================================================================

function mockEvaluateResume(candidate, targetJd, allJds) {
  const text = `${(candidate.skills || []).join(' ')} ${candidate.raw_resume_text || ''}`.toLowerCase();

  const scoreForJd = (jd) => {
    const keywords = {
      'jd-ai-eng': ['llm', 'agent', 'rag', 'langchain', 'langgraph', 'prompt', 'function calling', 'fastapi', 'python', '企业微信', '大模型', '结构化'],
      'jd-fe-sr': ['react', 'typescript', 'echarts', 'vite', 'next.js', '可视化', '大屏', '多维表格', '性能优化', '组件库', '架构'],
      'jd-qa-auto': ['自动化测试', 'playwright', 'appium', 'selenium', 'pytest', 'ci/cd', '回归', '测试平台', 'gitlab ci', '接口自动化', 'ai测试'],
    };
    const kwList = keywords[jd.id] || jd.must_have_skills.map((s) => s.toLowerCase());
    const hits = kwList.filter((k) => text.includes(k.toLowerCase()));
    let score = 46 + hits.length * 9;
    // Penalize fluff / low-depth signals
    if (/外包|切图|修改过模板|未写过|点点点|手工测试|换了4家/.test(candidate.raw_resume_text || '')) {
      score -= 24;
    }
    if (jd.id === 'jd-fe-sr' && /缺少大型.*前端|仅业余用React/.test(candidate.raw_resume_text || '')) {
      score -= 22;
    }
    // Bonus for quantified outcomes
    if (/\d+%|独立搭建|主导|核心产出|降本/.test(candidate.raw_resume_text || '')) {
      score += 7;
    }
    return { score: Math.max(25, Math.min(96, score)), hits };
  };

  const targetEval = scoreForJd(targetJd);

  // Check if candidate fits another JD dramatically better (Cross-JD transfer)
  let bestOther = null;
  for (const jd of allJds) {
    if (jd.id === targetJd.id) continue;
    const ev = scoreForJd(jd);
    if (!bestOther || ev.score > bestOther.score) {
      bestOther = { jd, ...ev };
    }
  }

  // Case 1: Strong cross-JD transfer gem
  if (bestOther && bestOther.score >= 76 && bestOther.score - targetEval.score >= 14) {
    return {
      result: {
        score: Math.min(64, targetEval.score),
        decision: 'transfer',
        summary: `与原投递「${targetJd.title}」实战深度偏弱，但核心项目经历与「${bestOther.jd.title}」高度契合，建议优先跨岗盘活。`,
        strengths: [
          `具备 ${bestOther.hits.slice(0, 3).join(' / ') || '相关方向'} 核心实战积累`,
          `期望薪资 ${candidate.expected_salary_k || 25}K 在转岗预算(${bestOther.jd.max_salary_k}K)舒适区间内`,
        ],
        risks: [`原投递「${targetJd.title}」方向架构经验不足`, '需通过邮件征询候选人转岗意愿'],
        transfer_jd_id: bestOther.jd.id,
        transfer_reason: `核心履历深度覆盖 ${bestOther.hits.slice(0, 3).join('、')}，与「${bestOther.jd.title}」岗位职责高度匹配`,
      },
      usage: { prompt_tokens: 420, completion_tokens: 185, total_tokens: 605 },
      model: 'mock-semantic-engine',
    };
  }

  // Case 2: Clear pass
  if (targetEval.score >= 72) {
    return {
      result: {
        score: targetEval.score,
        decision: 'pass',
        summary: `核心技术栈与「${targetJd.title}」高度契合，具备真实项目落地与量化提效成果，推荐进入 HR 终筛。`,
        strengths: [
          `命中关键能力：${targetEval.hits.slice(0, 4).join(' / ') || (candidate.skills || []).slice(0, 3).join(' / ')}`,
          `${candidate.education}学历 + ${candidate.years_exp}年相关经验，整体画像扎实`,
        ],
        risks: [
          candidate.expected_salary_k >= targetJd.max_salary_k * 0.9
            ? `期望薪资(${candidate.expected_salary_k}K)接近岗位预算上限(${targetJd.max_salary_k}K)`
            : '建议业务一面重点深挖核心项目主导深度与边界场景处理能力',
        ],
        transfer_jd_id: null,
        transfer_reason: null,
      },
      usage: { prompt_tokens: 410, completion_tokens: 170, total_tokens: 580 },
      model: 'mock-semantic-engine',
    };
  }

  // Case 3: Low match / fluff -> HITL pending rejection
  return {
    result: {
      score: Math.min(58, targetEval.score),
      decision: 'reject',
      summary: `虽包含基础技能关键词通过硬筛，但项目实战深度、架构复杂度与岗位核心要求存在明显差距，建议归入待淘汰池待 HR 复核。`,
      strengths: ['基础履历满足岗位硬门槛条件'],
      risks: ['缺少复杂系统架构与核心技术深度实战证明', '项目含金量与稳定性存在待确认风险'],
      transfer_jd_id: null,
      transfer_reason: null,
    },
    usage: { prompt_tokens: 390, completion_tokens: 150, total_tokens: 540 },
    model: 'mock-semantic-engine',
  };
}

function mockParseWeComMessage(messageText, candidates, jds) {
  const text = messageText.trim();
  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));

  // 1. Check analytics query intent
  if (/进度|卡点|漏斗|多少|缺人|渠道|淘汰|统计|汇总|怎么样|哪些岗位|概况/.test(text) && !candidates.some((c) => text.includes(c.name))) {
    return {
      parsed: {
        intent: 'query_stats',
        need_clarification: false,
        matched_candidate_ids: [],
        candidate_id: null,
        new_stage: null,
        interviewer: null,
        interview_time: null,
        interview_notes: null,
        bot_reply: '正在为您查询实时招聘数据库...',
      },
      usage: { total_tokens: 210 },
      model: 'mock-nlp-engine',
    };
  }

  // 2. Match candidates mentioned in message
  const matched = candidates.filter((c) => c.name && text.includes(c.name));
  if (matched.length > 1) {
    // Disambiguate if a JD title is also mentioned
    const narrowed = matched.filter((c) => text.includes(jdMap[c.current_jd_id] || ''));
    if (narrowed.length !== 1) {
      return {
        parsed: {
          intent: 'update_candidate',
          need_clarification: true,
          matched_candidate_ids: matched.map((c) => c.id),
          candidate_id: null,
          new_stage: null,
          interviewer: null,
          interview_time: null,
          interview_notes: null,
          bot_reply: '检测到多位同名候选人，请补充岗位名称后再确认。',
        },
        usage: { total_tokens: 180 },
        model: 'mock-nlp-engine',
      };
    }
  }

  // 3. Chitchat filter
  const hasRecruitWord = /面试|一面|二面|终面|通过|过了|淘汰|不合适|挂了|offer|Offer|入职|约面|转岗|候选人|面评|薪资|招聘/.test(text);
  if (matched.length === 0) {
    return {
      parsed: {
        intent: hasRecruitWord ? 'not_found' : 'chitchat',
        need_clarification: false,
        matched_candidate_ids: [],
        candidate_id: null,
        new_stage: null,
        interviewer: null,
        interview_time: null,
        interview_notes: null,
        bot_reply: hasRecruitWord
          ? '未在候选人花名册中匹配到对应姓名，请核对候选人姓名或先完成简历入库。'
          : '识别为日常群聊消息，已自动忽略，未触发花名册变更。',
      },
      usage: { total_tokens: 90 },
      model: 'mock-nlp-engine',
    };
  }

  const target = matched[0];
  let newStage = null;
  if (/已入职|入职报到|完成入职/.test(text)) newStage = '已入职';
  else if (/发\s*offer|已发\s*offer|推进.*offer|给\s*offer/i.test(text)) newStage = '已发Offer';
  else if (/淘汰|不合适|挂了|放弃|拒了|未通过/.test(text)) newStage = '面试淘汰';
  else if (/二面通过|二面过了|二面表现优秀|二面很强/.test(text)) newStage = '二面通过';
  else if (/一面通过|一面过了|一面过/.test(text)) newStage = '一面通过';
  else if (/约了|已约面|确认.*面试/.test(text)) newStage = '已约面';
  else if (/待约面|安排面试/.test(text)) newStage = '待约面';

  const interviewerMatch = text.match(/(?:面试官[换改为是：:\s]*|换|交给)([\u4e00-\u9fa5]{2,4})/);
  const timeMatch = text.match(/((?:今|明|后|本|下)周[一二三四五六日天](?:上午|下午|晚上)?\s*\d{1,2}(?:点半|点|:\d{2})?)/);
  const cleanedNotes = text.replace(/@招聘助手\s*/g, '').trim();

  return {
    parsed: {
      intent: 'update_candidate',
      need_clarification: false,
      matched_candidate_ids: [target.id],
      candidate_id: target.id,
      new_stage: newStage || target.stage,
      interviewer: interviewerMatch ? interviewerMatch[1] : null,
      interview_time: timeMatch ? timeMatch[1] : null,
      interview_notes: cleanedNotes,
      bot_reply: `已自动解析面评并同步更新「${target.name}」至【${newStage || target.stage}】，花名册与看板已实时刷新。`,
    },
    usage: { total_tokens: 260 },
    model: 'mock-nlp-engine',
  };
}

function mockGenerateAnalyticsAnswer(question, snapshot, isBriefing) {
  const analytics = snapshot.analytics || snapshot;
  const { kpis, channelRoi = [], jdProgress = [], rejectionReasons = [], overdueList = [] } = analytics;

  if (isBriefing) {
    const topOverdue = overdueList.length
      ? overdueList.map((o) => `• ${o.name}（${o.jd} · ${o.stage}）：${o.reason}，负责人 ${o.interviewer}`).join('\n')
      : '• 当前无超 24h 停滞节点，流程健康度良好。';
    const topReason = [...rejectionReasons].sort((a, b) => b.value - a.value)[0];
    const briefing = [
      `【今日招聘进展摘要】`,
      `1. 漏斗与提效：累计全量入库 ${kpis.totalResumes} 份简历，硬规则 0-Token 拦截 ${kpis.verifyRejected} 份，进入活跃推进主表 ${kpis.activeCount} 人（入主表率 ${kpis.passRate}%），推荐转岗盘活 ${kpis.transferCount} 人，已发 Offer / 入职 ${kpis.offerOrHired} 人。`,
      `2. 流程卡点预警（共 ${kpis.overdueCount} 项）：`,
      topOverdue,
      `3. 优化建议：`,
      `• 优先清理上述超时节点，面试官可直接在企微群 @招聘助手 语音/文字回传面评秒级改表；`,
      topReason
        ? `• 归档池中「${topReason.name}」占比最高（${topReason.value} 份），建议与业务方复核 JD 门槛及渠道定向关键词。`
        : `• 持续保持高转化渠道投入，定期抽检归档表防止误杀。`,
    ].join('\n');
    return { answer: briefing, usage: { total_tokens: 320 }, model: 'mock-analytics-engine' };
  }

  const q = question || '';
  if (/渠道|ROI|投放/i.test(q)) {
    const sorted = [...channelRoi].sort((a, b) => b.passRate - a.passRate);
    const lines = sorted.map(
      (c) => `• ${c.channel}：投递 ${c.total} 份，有效进入主表 ${c.passed} 份（有效率 ${c.passRate}%），进面 ${c.interviews} 人`
    );
    const best = sorted[0];
    return {
      answer: `基于当前实时数据库统计，各招聘渠道转化对比如下：\n${lines.join('\n')}\n\n建议：优先加码「${best?.channel || '企微内推'}」（有效率 ${best?.passRate ?? 0}%），对有效率偏低的外部渠道收紧关键词定向，减少低匹配简历灌水。`,
      usage: { total_tokens: 240 },
      model: 'mock-analytics-engine',
    };
  }

  if (/淘汰|原因|JD|薪资|预算/i.test(q)) {
    const sorted = [...rejectionReasons].sort((a, b) => b.value - a.value);
    const lines = sorted.map((r) => `• ${r.name}：${r.value} 份`);
    return {
      answer: `当前归档池共沉淀 ${kpis.archiveCount} 份未入主表简历，主要归因分布：\n${
        lines.length ? lines.join('\n') : '• 暂无淘汰归档记录'
      }\n\n建议：\n1. 若「薪资超预算」偏多，建议在 JD 明确薪资带宽避免无效投递；\n2. 针对「AI语义深度不足」，建议在投递入口补充核心项目经验必答题；\n3. 善用「推荐转岗分流」功能，及时在 Sheet 2 确认发信以盘活跨岗人才。`,
      usage: { total_tokens: 250 },
      model: 'mock-analytics-engine',
    };
  }

  // Default: bottleneck & HC progress
  const jdLines = jdProgress.map(
    (j) => `• ${j.title}（${j.department}）：目标 HC ${j.hc}，已入职 ${j.hired}，Offer ${j.offer}，活跃推进 ${j.activeCount} 人，超时卡点 ${j.overdue} 项`
  );
  const overdueLines = overdueList.map(
    (o) => `• ${o.name}（${o.jd} · ${o.stage}）：${o.reason}（负责人：${o.interviewer}）`
  );
  return {
    answer: `当前全量投递 ${kpis.totalResumes} 份，活跃推进 ${kpis.activeCount} 人，超时卡点 ${kpis.overdueCount} 项。\n\n【各岗位 HC 缺口】\n${jdLines.join(
      '\n'
    )}\n\n【最紧急卡点】\n${overdueLines.length ? overdueLines.join('\n') : '暂无超 24h 卡点'}`,
    usage: { total_tokens: 260 },
    model: 'mock-analytics-engine',
  };
}

// ============================================================================
// Public Service Functions (Auto-route: Real LLM when key exists, Mock otherwise)
// ============================================================================

export async function parseRawResumeWithLLM(rawText) {
  if (isMockMode()) {
    return { content: '', parsed: null, usage: { total_tokens: 0 }, model: 'mock-heuristic-parser' };
  }

  const systemPrompt = `你是专业招聘简历解析引擎。请从原始简历文本中精准提取候选人结构化字段，严格返回纯 JSON 对象，不要输出多余解释。
JSON Schema:
{
  "name": "字符串，候选人姓名",
  "phone": "字符串，手机号，未找到填空字符串",
  "email": "字符串，邮箱，未找到填空字符串",
  "education": "高中/大专/本科/硕士/博士 之一",
  "years_exp": 整数工作年限,
  "city": "字符串，所在或期望工作城市，如北京",
  "expected_salary_k": 整数期望月薪(单位K，未提及填0),
  "skills": ["技能关键词数组，最多8个"]
}`;

  return callLLM({
    systemPrompt,
    userPrompt: `原始简历文本：\n${rawText.slice(0, 4000)}`,
    temperature: 0,
    expectJson: true,
  });
}

export async function evaluateResumeWithLLM(candidate, targetJd, allJds) {
  if (isMockMode()) {
    return mockEvaluateResume(candidate, targetJd, allJds);
  }

  const otherJds = allJds
    .filter((j) => j.id !== targetJd.id)
    .map(
      (j) =>
        `- ID: ${j.id} | 岗位: ${j.title}(${j.department}) | 城市:${j.city} | 预算:${j.max_salary_k}K | 必备:${j.must_have_skills.join(',')} | 描述:${j.description}`
    )
    .join('\n');

  const systemPrompt = `你是 Testin 云测的资深 AI 招聘评审专家。请对已通过硬规则初筛的候选人进行深度 JD 语义匹配评估，同时评估是否更适合公司其他在招岗位（推荐转岗）。

评判标准：
1. decision = "pass"（推荐进入 HR 终筛）：与目标 JD 核心实战经验匹配，评分 >= 72。
2. decision = "transfer"（推荐转岗）：与目标 JD 匹配度不够高，但核心经历明显契合其他某个在招岗位，请给出目标 transfer_jd_id 和转岗理由。
3. decision = "reject"（建议淘汰）：虽含关键词，但实际深度严重不足、水分大或与所有在招岗位均不匹配（评分 < 65 且无合适转岗）。

请严格返回纯 JSON 对象，不要包含任何 Markdown 以外文字：
{
  "score": 0到100的整数,
  "decision": "pass" | "transfer" | "reject",
  "summary": "60字以内的核心评估结论",
  "strengths": ["优势点1", "优势点2"],
  "risks": ["风险/待考察点1", "风险点2"],
  "transfer_jd_id": "若 decision 为 transfer 填对应岗位 ID，否则为 null",
  "transfer_reason": "若 decision 为 transfer 说明为何更适合该岗位(50字内)，否则为 null"
}`;

  const userPrompt = `【目标岗位 JD】
ID: ${targetJd.id}
岗位名称: ${targetJd.title} (${targetJd.department})
预算: ${targetJd.max_salary_k}K | 城市: ${targetJd.city} | 要求年限: >=${targetJd.min_years}年 | 学历: ${targetJd.required_education}
必备技能: ${targetJd.must_have_skills.join(', ')}
岗位职责与要求: ${targetJd.description}

【公司其他在招岗位（用于转岗评估）】
${otherJds || '无'}

【候选人信息】
姓名: ${candidate.name}
学历: ${candidate.education} | 年限: ${candidate.years_exp}年 | 城市: ${candidate.city} | 期望薪资: ${candidate.expected_salary_k || '未填'}K
技能标签: ${(candidate.skills || []).join(', ')}
简历全文:
${candidate.raw_resume_text}`;

  const res = await callLLM({
    systemPrompt,
    userPrompt,
    temperature: 0.1,
    expectJson: true,
  });

  const p = res.parsed || {};
  const validDecisions = ['pass', 'transfer', 'reject'];
  const decision = validDecisions.includes(p.decision) ? p.decision : Number(p.score) >= 72 ? 'pass' : 'reject';

  return {
    result: {
      score: Math.max(0, Math.min(100, Number(p.score) || 60)),
      decision,
      summary: p.summary || 'AI 已完成语义评估',
      strengths: Array.isArray(p.strengths) ? p.strengths.slice(0, 4) : [],
      risks: Array.isArray(p.risks) ? p.risks.slice(0, 4) : [],
      transfer_jd_id: decision === 'transfer' && allJds.some((j) => j.id === p.transfer_jd_id) ? p.transfer_jd_id : null,
      transfer_reason: decision === 'transfer' ? p.transfer_reason || '技能背景与目标转岗职位高度契合' : null,
    },
    usage: res.usage,
    model: res.model,
  };
}

export async function parseWeComMessageWithLLM(messageText, candidates, jds) {
  if (isMockMode()) {
    return mockParseWeComMessage(messageText, candidates, jds);
  }

  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));
  const roster = candidates
    .map(
      (c) =>
        `- id:${c.id} | 姓名:${c.name} | 岗位:${jdMap[c.current_jd_id] || c.current_jd_id} | 表:${c.sheet_type} | 当前阶段:${c.stage} | 面试官:${c.interviewer || '未分配'}`
    )
    .join('\n');

  const systemPrompt = `你是企业微信招聘协同群的「AI 招聘助手」。面试官或 HR 会用口语化消息汇报面试结果、约面安排或询问数据。
请结合当前候选人名册，解析消息意图并输出严格 JSON。

可用合法阶段(new_stage)枚举：
"待HR终筛" | "待业务初筛" | "待约面" | "已约面" | "一面通过" | "二面通过" | "已发Offer" | "已入职" | "面试淘汰"

规则：
1. 如果消息是在更新某位候选人的进度/面评/约面，intent = "update_candidate"。
2. 实体消歧：若消息提到的姓名在名册中匹配到多位候选人且无法通过岗位区分，设 need_clarification = true 并列出 matched_candidate_ids。
3. 若消息未匹配到任何已知候选人，intent = "not_found"。
4. 若消息是在问招聘数据、进度、漏斗、卡点等问题，intent = "query_stats"。
5. 若只是普通闲聊与招聘无关，intent = "chitchat"。

严格输出纯 JSON：
{
  "intent": "update_candidate" | "query_stats" | "not_found" | "chitchat",
  "need_clarification": false,
  "matched_candidate_ids": ["匹配到的候选人ID"],
  "candidate_id": "唯一匹配到的候选人ID，否则为null",
  "new_stage": "合法阶段枚举之一，若未变更则填null",
  "interviewer": "提取的新面试官姓名，未提及填null",
  "interview_time": "提取的面试时间（如 周二 14:00），未提及填null",
  "interview_notes": "精炼整理后的结构化面评/备注，未提及填null",
  "bot_reply": "给企微群的自然、专业简短回复"
}`;

  const res = await callLLM({
    systemPrompt,
    userPrompt: `【当前候选人名册】\n${roster}\n\n【企微群新消息】\n${messageText}`,
    temperature: 0.1,
    expectJson: true,
  });

  return {
    parsed: res.parsed,
    usage: res.usage,
    model: res.model,
  };
}

export async function generateAnalyticsAnswerWithLLM(question, analyticsSnapshot, isBriefing = false) {
  if (isMockMode()) {
    return mockGenerateAnalyticsAnswer(question, analyticsSnapshot, isBriefing);
  }

  const systemPrompt = isBriefing
    ? `你是 Testin 云测招聘效能 AI 参谋。请根据提供的实时招聘漏斗和候选人数据，生成一份简洁、有洞察、可直接发到企业微信管理群的「每日 AI 招聘简报」。
要求：
1. 包含核心进展（投递、两层筛选提效、面试与 Offer 进展）
2. 点出当前最需要人工介入的卡点（超时预警、待确认转岗/淘汰）
3. 给出 2 条基于数据的具体提效或 JD 调整建议
4. 使用清晰的分点排版，控制在 280 字以内。`
    : `你是 Testin 云测招聘数据分析 AI 助手。请严格基于下面提供的实时数据库统计快照回答管理层或 HR 的提问，禁止编造不存在的候选人或数字。回答精炼、结构清晰，直接给出数据结论和可执行建议。`;

  const res = await callLLM({
    systemPrompt,
    userPrompt: `${isBriefing ? '请生成今日招聘简报。' : `用户提问：${question}`}\n\n【实时数据库统计快照】\n${JSON.stringify(analyticsSnapshot, null, 2)}`,
    temperature: 0.2,
    expectJson: false,
  });

  return {
    answer: res.content.trim(),
    usage: res.usage,
    model: res.model,
  };
}
