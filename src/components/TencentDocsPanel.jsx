import React, { useState } from 'react';
import {
  FileSpreadsheet,
  AlertCircle,
  RotateCcw,
  History,
  X,
  Search,
  Mail,
} from 'lucide-react';
import { api } from '../api.js';

const ACTIVE_STAGES = [
  '待HR终筛',
  '待业务初筛',
  '待约面',
  '已约面',
  '一面通过',
  '二面通过',
  '已发Offer',
  '已入职',
  '面试淘汰',
];

function stageDotColor(stage) {
  if (['已入职', '已发Offer'].includes(stage)) return 'bg-emerald-500';
  if (['一面通过', '二面通过'].includes(stage)) return 'bg-teal-500';
  if (['已约面', '待约面'].includes(stage)) return 'bg-[#0052d9]';
  if (['待HR终筛', '待业务初筛'].includes(stage)) return 'bg-amber-500';
  if (stage.includes('转岗')) return 'bg-amber-500';
  return 'bg-rose-500';
}

export default function TencentDocsPanel({
  jds,
  candidates,
  analytics,
  syncLogs,
  onRefresh,
  notify,
  onSelectCandidate,
  onSwitchTab,
}) {
  const [activeSheet, setActiveSheet] = useState('sheet1');
  const [jdFilter, setJdFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [batchConfirming, setBatchConfirming] = useState(false);
  const [showSyncLogs, setShowSyncLogs] = useState(false);

  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));

  const activeList = candidates.filter((c) => {
    if (c.sheet_type !== 'active') return false;
    if (jdFilter !== 'all' && c.current_jd_id !== jdFilter) return false;
    if (search && !`${c.name} ${c.channel} ${c.stage} ${c.interviewer || ''}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const archiveList = candidates.filter((c) => {
    if (c.sheet_type !== 'archive') return false;
    if (jdFilter !== 'all' && c.target_jd_id !== jdFilter) return false;
    if (search && !`${c.name} ${c.channel} ${c.stage} ${c.llm_summary || ''}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const pendingArchiveCount = candidates.filter(
    (c) => c.sheet_type === 'archive' && ['AI待确认淘汰', 'AI推荐转岗待确认'].includes(c.stage)
  ).length;

  const handleAction = async (candidateId, payload, successMsg) => {
    setBusyId(candidateId);
    try {
      await api.advanceCandidate(candidateId, payload);
      await onRefresh();
      notify(successMsg, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRecover = async (c) => {
    setBusyId(c.id);
    try {
      await api.recoverCandidate(c.id, c.transfer_jd_id || c.target_jd_id);
      await onRefresh();
      notify(`已将 ${c.name} 捞回至活跃推进表`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmBatch = async () => {
    setBatchConfirming(true);
    try {
      const res = await api.confirmArchiveBatch();
      await onRefresh();
      notify(`已发送 ${res.sentTransfers} 封转岗邀约、${res.sentRejects} 封结果反馈邮件`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBatchConfirming(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Authentic Tencent SmartSheet Container */}
      <div className="bg-white rounded-lg border border-zinc-200/90 overflow-hidden">
        {/* Document Header */}
        <div className="px-5 py-3 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 text-[#0052d9]" strokeWidth={1.75} />
            <span className="text-[13px] font-semibold text-zinc-900">2026_Testin_招聘全流程花名册.xlsx</span>
            <span className="text-[11px] text-zinc-400">·</span>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              已与中心库实时同步
            </span>
          </div>

          <div className="flex items-center gap-2">
            {activeSheet !== 'sheet3' && (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="搜索姓名 / 渠道 / 面试官"
                    className="pl-8 pr-2.5 py-1 text-[12px] bg-[#f8f9fb] border border-zinc-200 rounded-md focus:outline-none focus:bg-white focus:border-[#0052d9] w-44"
                  />
                </div>
                <select
                  value={jdFilter}
                  onChange={(e) => setJdFilter(e.target.value)}
                  className="px-2.5 py-1 text-[12px] bg-white border border-zinc-200 rounded-md text-zinc-700"
                >
                  <option value="all">全部岗位</option>
                  {jds.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </select>
              </>
            )}
            <button
              onClick={() => setShowSyncLogs(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] text-zinc-600 hover:text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-zinc-400" /> 同步记录 ({syncLogs.length})
            </button>
          </div>
        </div>

        {/* Spreadsheet View Tabs */}
        <div className="px-5 bg-[#fafafa] border-b border-zinc-200/80 flex items-center gap-5 text-[12px]">
          <button
            onClick={() => setActiveSheet('sheet1')}
            className={`py-2.5 border-b-2 font-medium transition cursor-pointer ${
              activeSheet === 'sheet1'
                ? 'border-[#0052d9] text-[#0052d9]'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            }`}
          >
            活跃推进主表 <span className="ml-1 tabular-nums text-zinc-400">{candidates.filter((c) => c.sheet_type === 'active').length}</span>
          </button>
          <button
            onClick={() => setActiveSheet('sheet2')}
            className={`py-2.5 border-b-2 font-medium transition flex items-center gap-1.5 cursor-pointer ${
              activeSheet === 'sheet2'
                ? 'border-[#0052d9] text-[#0052d9]'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            }`}
          >
            <span>归档与转岗复核</span>
            <span className="tabular-nums text-zinc-400">{candidates.filter((c) => c.sheet_type === 'archive').length}</span>
            {pendingArchiveCount > 0 && (
              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                {pendingArchiveCount} 待确认
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveSheet('sheet3')}
            className={`py-2.5 border-b-2 font-medium transition cursor-pointer ${
              activeSheet === 'sheet3'
                ? 'border-[#0052d9] text-[#0052d9]'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            }`}
          >
            自动统计汇总
          </button>
        </div>

        {/* SHEET 1: Dense Clean Spreadsheet */}
        {activeSheet === 'sheet1' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="bg-[#f8f9fb] border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 px-4 font-medium border-r border-zinc-100">候选人</th>
                  <th className="py-2.5 px-3 font-medium border-r border-zinc-100">岗位 / 渠道</th>
                  <th className="py-2.5 px-3 font-medium border-r border-zinc-100 w-16 text-center">匹配分</th>
                  <th className="py-2.5 px-3 font-medium border-r border-zinc-100">当前阶段</th>
                  <th className="py-2.5 px-3 font-medium border-r border-zinc-100">面试官 / 排期</th>
                  <th className="py-2.5 px-3 font-medium border-r border-zinc-100">评估摘要与面评</th>
                  <th className="py-2.5 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {activeList.map((c) => (
                  <tr
                    key={c.id}
                    className={`hover:bg-[#f5f8ff] transition ${c.is_overdue ? 'bg-rose-50/30' : ''}`}
                  >
                    <td className="py-2.5 px-4 align-top border-r border-zinc-100">
                      <button
                        onClick={() => onSelectCandidate(c)}
                        className="font-semibold text-zinc-900 hover:text-[#0052d9] text-left cursor-pointer"
                      >
                        {c.name}
                      </button>
                      <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                        {c.education} · {c.years_exp}年 · {c.expected_salary_k}K
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top border-r border-zinc-100">
                      <div className="text-zinc-800 font-medium">{jdMap[c.current_jd_id] || c.current_jd_id}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{c.channel}</div>
                    </td>
                    <td className="py-2.5 px-3 align-top text-center border-r border-zinc-100">
                      <span className="font-semibold tabular-nums text-zinc-900">{c.llm_score}</span>
                    </td>
                    <td className="py-2.5 px-3 align-top border-r border-zinc-100">
                      <div className="inline-flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stageDotColor(c.stage)}`} />
                        <select
                          value={c.stage}
                          disabled={busyId === c.id}
                          onChange={(e) =>
                            handleAction(c.id, { new_stage: e.target.value }, `已更新 ${c.name} 状态为「${e.target.value}」`)
                          }
                          className="bg-transparent text-zinc-800 font-medium text-[12px] focus:outline-none cursor-pointer pr-1"
                        >
                          {ACTIVE_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      {c.is_overdue && (
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-rose-600">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span className="truncate max-w-[160px]" title={c.overdue_reason}>
                            {c.overdue_reason || '超 24h 未推进'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top border-r border-zinc-100">
                      <div className="text-zinc-800">{c.interviewer || '-'}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{c.interview_time || '待排期'}</div>
                    </td>
                    <td className="py-2.5 px-3 align-top border-r border-zinc-100 max-w-xs">
                      <p className="text-zinc-600 line-clamp-2 leading-relaxed">{c.interview_notes || c.llm_summary}</p>
                    </td>
                    <td className="py-2.5 px-4 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {c.stage === '待HR终筛' && (
                          <button
                            disabled={busyId === c.id}
                            onClick={() =>
                              handleAction(c.id, { action: 'hr_approve' }, `HR 终筛通过，已推送业务方初筛`)
                            }
                            className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] rounded cursor-pointer"
                          >
                            终筛通过
                          </button>
                        )}
                        {c.stage === '待业务初筛' && (
                          <button
                            disabled={busyId === c.id}
                            onClick={() =>
                              handleAction(c.id, { action: 'send_interview_invite' }, `已发送约面选时间邮件给 ${c.name}`)
                            }
                            className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] rounded cursor-pointer"
                          >
                            发约面邮件
                          </button>
                        )}
                        {c.stage === '待约面' && (
                          <button
                            onClick={() => onSwitchTab('wecom')}
                            className="px-2 py-1 text-[11px] font-medium text-[#0052d9] hover:bg-[#edf3ff] rounded cursor-pointer"
                          >
                            去邮件选时间
                          </button>
                        )}
                        {['已约面', '一面通过'].includes(c.stage) && (
                          <button
                            onClick={() => onSwitchTab('wecom')}
                            className="px-2 py-1 text-[11px] font-medium text-[#0052d9] hover:bg-[#edf3ff] rounded cursor-pointer"
                          >
                            企微录面评
                          </button>
                        )}
                        <button
                          onClick={() => onSelectCandidate(c)}
                          className="text-[11px] text-zinc-400 hover:text-zinc-800 cursor-pointer"
                        >
                          详情
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {activeList.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-zinc-400">
                      暂无匹配的活跃候选人记录
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* SHEET 2: Archive & HITL Audit */}
        {activeSheet === 'sheet2' && (
          <div>
            <div className="px-5 py-2.5 bg-[#fafafa] border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[12px] text-zinc-600 border-l-2 border-amber-500 pl-2.5">
                模型初筛标记为「待淘汰 / 推荐转岗」的候选人需经 HR 复核确认后统一发信，支持随时抽检捞回主表。
              </div>
              <button
                disabled={pendingArchiveCount === 0 || batchConfirming}
                onClick={handleConfirmBatch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 rounded-md cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                {batchConfirming ? '发送中...' : `确认并批量发信 (${pendingArchiveCount})`}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="bg-[#f8f9fb] border-b border-zinc-200 text-zinc-500">
                    <th className="py-2.5 px-4 font-medium border-r border-zinc-100">候选人</th>
                    <th className="py-2.5 px-3 font-medium border-r border-zinc-100">原投递岗位</th>
                    <th className="py-2.5 px-3 font-medium border-r border-zinc-100">过滤层级</th>
                    <th className="py-2.5 px-3 font-medium border-r border-zinc-100">归档状态</th>
                    <th className="py-2.5 px-3 font-medium border-r border-zinc-100">原因与转岗建议</th>
                    <th className="py-2.5 px-4 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {archiveList.map((c) => (
                    <tr key={c.id} className="hover:bg-[#f5f8ff]">
                      <td className="py-2.5 px-4 align-top border-r border-zinc-100">
                        <button
                          onClick={() => onSelectCandidate(c)}
                          className="font-semibold text-zinc-900 hover:text-[#0052d9] cursor-pointer"
                        >
                          {c.name}
                        </button>
                        <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                          {c.education} · {c.years_exp}年 · {c.city} · {c.expected_salary_k}K
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top border-r border-zinc-100 text-zinc-700">
                        <div>{jdMap[c.target_jd_id] || c.target_jd_id}</div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">{c.channel}</div>
                      </td>
                      <td className="py-2.5 px-3 align-top border-r border-zinc-100 text-zinc-600">
                        {!c.verify_passed ? '硬规则 (0 Token)' : `语义模型 (${c.llm_score}分)`}
                      </td>
                      <td className="py-2.5 px-3 align-top border-r border-zinc-100">
                        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-800">
                          <span className={`w-1.5 h-1.5 rounded-full ${stageDotColor(c.stage)}`} />
                          {c.stage}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 align-top border-r border-zinc-100 max-w-md">
                        <p className="text-zinc-600 leading-relaxed">{c.llm_summary}</p>
                        {c.transfer_jd_id && (
                          <div className="text-amber-700 font-medium mt-1">
                            建议转岗：{jdMap[c.transfer_jd_id]}（{c.transfer_reason}）
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 align-top text-right whitespace-nowrap">
                        <button
                          disabled={busyId === c.id}
                          onClick={() => handleRecover(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0052d9] hover:bg-[#edf3ff] border border-zinc-200 rounded cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> 捞回主表
                        </button>
                      </td>
                    </tr>
                  ))}
                  {archiveList.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-zinc-400">
                        暂无归档记录
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SHEET 3: Auto-Aggregated Summary */}
        {activeSheet === 'sheet3' && (
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 border border-zinc-200 rounded-md divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 bg-white">
              <div className="p-3.5">
                <div className="text-[11px] text-zinc-500">全量投递简历</div>
                <div className="text-xl font-semibold tabular-nums text-zinc-900 mt-1">{analytics.kpis.totalResumes}</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-zinc-500">硬规则拦截 (0 Token)</div>
                <div className="text-xl font-semibold tabular-nums text-zinc-900 mt-1">{analytics.kpis.verifyRejected}</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-zinc-500">活跃推进 / 归档复核</div>
                <div className="text-xl font-semibold tabular-nums text-[#0052d9] mt-1">
                  {analytics.kpis.activeCount} / {analytics.kpis.archiveCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-zinc-500">算力成本 / 节省工时</div>
                <div className="text-lg font-semibold tabular-nums text-emerald-700 mt-1">
                  ¥{analytics.kpis.estimatedCostCny} · {analytics.kpis.savedMinutes}分钟
                </div>
              </div>
            </div>

            <table className="w-full text-left border border-zinc-200 text-[12px]">
              <thead className="bg-[#f8f9fb] border-b border-zinc-200 text-zinc-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">岗位名称</th>
                  <th className="py-2.5 px-3 font-medium">部门</th>
                  <th className="py-2.5 px-3 font-medium text-right">HC</th>
                  <th className="py-2.5 px-3 font-medium text-right">总投递</th>
                  <th className="py-2.5 px-3 font-medium text-right">活跃推进</th>
                  <th className="py-2.5 px-3 font-medium text-right">面试中</th>
                  <th className="py-2.5 px-3 font-medium text-right">Offer / 入职</th>
                  <th className="py-2.5 px-4 font-medium text-right">超时卡点</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 tabular-nums">
                {analytics.jdProgress.map((row) => (
                  <tr key={row.jdId} className="hover:bg-[#fafafa]">
                    <td className="py-2.5 px-4 font-medium text-zinc-900">{row.title}</td>
                    <td className="py-2.5 px-3 text-zinc-500">{row.department}</td>
                    <td className="py-2.5 px-3 text-right font-medium">{row.hc}</td>
                    <td className="py-2.5 px-3 text-right">{row.totalApplied}</td>
                    <td className="py-2.5 px-3 text-right text-[#0052d9] font-medium">{row.activeCount}</td>
                    <td className="py-2.5 px-3 text-right">{row.interviewing}</td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 font-medium">
                      {row.offer} / {row.hired}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {row.overdue > 0 ? (
                        <span className="text-rose-600 font-medium">{row.overdue} 项</span>
                      ) : (
                        <span className="text-zinc-400">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sync Audit Drawer Modal */}
      {showSyncLogs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="bg-white rounded-lg shadow-xl border border-zinc-200 w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-200 flex items-center justify-between bg-[#fafafa]">
              <span className="text-[13px] font-semibold text-zinc-900">TencentDocsSmartSheetAdapter 同步流水</span>
              <button onClick={() => setShowSyncLogs(false)} className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[68vh] overflow-y-auto space-y-2.5">
              {syncLogs.map((log) => (
                <div key={log.id} className="p-3 rounded-md bg-[#fafafa] border border-zinc-200/80 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-medium text-[#0052d9]">
                      {log.target} · {log.action}
                    </span>
                    <span className="text-[11px] text-zinc-400 tabular-nums">
                      {log.created_at.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <pre className="mt-1.5 text-[11px] font-mono text-zinc-600 bg-white p-2 rounded border border-zinc-200/70 overflow-x-auto">
                    {JSON.stringify(log.payload, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
