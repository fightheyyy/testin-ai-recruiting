import { db, hydrateCandidate, hydrateJd } from '../db.js';

const ACTIVE_STAGE_ORDER = [
  '待HR终筛',
  '待业务初筛',
  '待约面',
  '已约面',
  '一面通过',
  '二面通过',
  '已发Offer',
  '已入职',
];

function reachedStage(candidate, targetStage) {
  if (candidate.sheet_type !== 'active') return false;
  if (candidate.stage === '面试淘汰') {
    return ['待HR终筛', '待业务初筛', '待约面', '已约面'].includes(targetStage);
  }
  const curIdx = ACTIVE_STAGE_ORDER.indexOf(candidate.stage);
  const tgtIdx = ACTIVE_STAGE_ORDER.indexOf(targetStage);
  return curIdx >= 0 && tgtIdx >= 0 && curIdx >= tgtIdx;
}

export function computeAnalytics() {
  const jds = db.prepare('SELECT * FROM jds').all().map(hydrateJd);
  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j]));
  const candidates = db.prepare('SELECT * FROM candidates ORDER BY created_at DESC').all().map(hydrateCandidate);

  const totalResumes = candidates.length;
  const verifyPassed = candidates.filter((c) => c.verify_passed).length;
  const verifyRejected = totalResumes - verifyPassed;
  const activeCandidates = candidates.filter((c) => c.sheet_type === 'active');
  const archiveCandidates = candidates.filter((c) => c.sheet_type === 'archive');
  const transferCount = candidates.filter((c) => c.transfer_jd_id || c.llm_decision === 'transfer').length;
  const overdueCandidates = activeCandidates.filter((c) => c.is_overdue);
  const hiredTotal = activeCandidates.filter((c) => c.stage === '已入职').length;
  const offerOrHired = activeCandidates.filter((c) => ['已发Offer', '已入职'].includes(c.stage)).length;
  const totalTokens = candidates.reduce((acc, c) => acc + (c.llm_tokens_used || 0), 0);

  // Cost estimate based on low-cost domestic production LLM (~¥0.002 / 1k tokens)
  const estimatedCostCny = ((totalTokens / 1000) * 0.002).toFixed(4);
  // Estimated HR time saved: ~6 mins per resume automated screening + 4 mins per status sync
  const savedMinutes = totalResumes * 6 + activeCandidates.length * 4;

  // 1. Full Recruitment Funnel
  const funnel = [
    { stage: '简历总投递', count: totalResumes },
    { stage: '硬规则通过', count: verifyPassed },
    { stage: 'AI初筛进入主表', count: activeCandidates.length },
    { stage: 'HR终筛通过', count: candidates.filter((c) => reachedStage(c, '待业务初筛')).length },
    { stage: '已约面/进入面试', count: candidates.filter((c) => reachedStage(c, '已约面')).length },
    { stage: '面试通过', count: candidates.filter((c) => reachedStage(c, '一面通过')).length },
    { stage: 'Offer / 入职', count: offerOrHired },
  ].map((item, idx, arr) => ({
    ...item,
    conversionRate:
      idx === 0 || arr[0].count === 0 ? 100 : Math.round((item.count / arr[0].count) * 100),
    stepRate:
      idx === 0 || arr[idx - 1].count === 0 ? 100 : Math.round((item.count / arr[idx - 1].count) * 100),
  }));

  // 2. Channel ROI
  const channelStatsMap = {};
  for (const c of candidates) {
    const ch = c.channel || '其他渠道';
    if (!channelStatsMap[ch]) {
      channelStatsMap[ch] = { channel: ch, total: 0, passed: 0, interviews: 0 };
    }
    channelStatsMap[ch].total += 1;
    if (c.sheet_type === 'active') channelStatsMap[ch].passed += 1;
    if (reachedStage(c, '已约面')) channelStatsMap[ch].interviews += 1;
  }
  const channelRoi = Object.values(channelStatsMap).map((ch) => ({
    ...ch,
    passRate: ch.total ? Math.round((ch.passed / ch.total) * 100) : 0,
  }));

  // 3. JD HC Progress
  const jdProgress = jds.map((jd) => {
    const jdCands = candidates.filter((c) => c.current_jd_id === jd.id);
    const active = jdCands.filter((c) => c.sheet_type === 'active');
    const hired = active.filter((c) => c.stage === '已入职').length;
    const interviewing = active.filter((c) => ['已约面', '一面通过', '二面通过'].includes(c.stage)).length;
    const offer = active.filter((c) => c.stage === '已发Offer').length;
    const overdue = active.filter((c) => c.is_overdue).length;
    return {
      jdId: jd.id,
      title: jd.title,
      department: jd.department,
      hc: jd.hc,
      totalApplied: jdCands.length,
      activeCount: active.length,
      interviewing,
      offer,
      hired,
      overdue,
    };
  });

  // 4. Rejection Reason Attribution (proving why storing 100% of resumes matters!)
  const reasonBuckets = {
    薪资超预算: 0,
    年限或学历不符: 0,
    城市不匹配: 0,
    缺少必备技能: 0,
    AI语义深度不足: 0,
    推荐转岗分流: 0,
  };
  for (const c of archiveCandidates) {
    if (!c.verify_passed) {
      const joined = c.verify_reasons.join(' ');
      if (joined.includes('薪资')) reasonBuckets['薪资超预算'] += 1;
      if (joined.includes('年限') || joined.includes('学历')) reasonBuckets['年限或学历不符'] += 1;
      if (joined.includes('城市')) reasonBuckets['城市不匹配'] += 1;
      if (joined.includes('技能')) reasonBuckets['缺少必备技能'] += 1;
    } else if (c.llm_decision === 'transfer' || c.transfer_jd_id) {
      reasonBuckets['推荐转岗分流'] += 1;
    } else {
      reasonBuckets['AI语义深度不足'] += 1;
    }
  }
  const rejectionReasons = Object.entries(reasonBuckets)
    .filter(([, count]) => count > 0)
    .map(([name, value]) => ({ name, value }));

  return {
    kpis: {
      totalResumes,
      verifyPassed,
      verifyRejected,
      activeCount: activeCandidates.length,
      archiveCount: archiveCandidates.length,
      transferCount,
      overdueCount: overdueCandidates.length,
      offerOrHired,
      hiredTotal,
      passRate: totalResumes ? Math.round((activeCandidates.length / totalResumes) * 100) : 0,
      totalTokens,
      estimatedCostCny,
      savedMinutes,
    },
    funnel,
    channelRoi,
    jdProgress,
    rejectionReasons,
    overdueList: overdueCandidates.map((c) => ({
      id: c.id,
      name: c.name,
      jd: jdMap[c.current_jd_id]?.title || c.current_jd_id,
      stage: c.stage,
      interviewer: c.interviewer || '未分配',
      reason: c.overdue_reason || '超过 24h 未推进',
    })),
  };
}
