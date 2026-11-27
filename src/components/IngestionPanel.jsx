import React, { useState } from 'react';
import {
  Upload,
  FileText,
  SlidersHorizontal,
  Loader2,
  ArrowRight,
  RefreshCw,
  Check,
  X,
} from 'lucide-react';
import { api } from '../api.js';

export default function IngestionPanel({ jds, onRefresh, notify, onSelectCandidate, onSwitchTab }) {
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResults, setBatchResults] = useState([]);
  const [uploadMode, setUploadMode] = useState('file');
  const [selectedJdId, setSelectedJdId] = useState(jds[0]?.id || 'jd-ai-eng');
  const [channel, setChannel] = useState('企微内推');
  const [rawText, setRawText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [submittingSingle, setSubmittingSingle] = useState(false);
  const [editingJdId, setEditingJdId] = useState(null);
  const [jdDraft, setJdDraft] = useState({});

  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));

  const handleRunMockBatch = async () => {
    setBatchLoading(true);
    setBatchResults([]);
    try {
      const res = await api.ingestMockBatch();
      setBatchResults(res.results || []);
      await onRefresh();
      notify(`已完成 ${res.results.length} 份投递简历的规则校验与模型初筛`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBatchLoading(false);
    }
  };

  const handleSingleSubmit = async (e) => {
    e.preventDefault();
    setSubmittingSingle(true);
    try {
      let res;
      if (uploadMode === 'file') {
        if (!selectedFile) throw new Error('请选择本地 PDF / DOCX / TXT 简历文件');
        const fd = new FormData();
        fd.append('file', selectedFile);
        fd.append('target_jd_id', selectedJdId);
        fd.append('channel', channel);
        res = await api.ingestResumeFile(fd);
      } else {
        if (!rawText.trim()) throw new Error('请粘贴候选人简历文本');
        res = await api.ingestResumeText({
          raw_text: rawText,
          target_jd_id: selectedJdId,
          channel,
        });
      }
      setBatchResults((prev) => [res.result, ...prev]);
      setRawText('');
      setSelectedFile(null);
      await onRefresh();
      notify(
        res.result.status === 'duplicate'
          ? `检测到重复投递：${res.result.name}`
          : `${res.result.candidate?.name} 已完成筛选并写入花名册`,
        'success'
      );
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmittingSingle(false);
    }
  };

  const startEditJd = (jd) => {
    setEditingJdId(jd.id);
    setJdDraft({
      min_years: jd.min_years,
      max_salary_k: jd.max_salary_k,
      required_education: jd.required_education,
      city: jd.city,
      must_have_skills: jd.must_have_skills.join(', '),
    });
  };

  const saveJdRules = async (jdId) => {
    try {
      await api.updateJd(jdId, {
        min_years: Number(jdDraft.min_years),
        max_salary_k: Number(jdDraft.max_salary_k),
        required_education: jdDraft.required_education,
        city: jdDraft.city,
        must_have_skills: jdDraft.must_have_skills
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setEditingJdId(null);
      await onRefresh();
      notify('岗位筛选门槛已保存', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Pipeline Bar (Clean Neutral Enterprise Style) */}
      <div className="bg-white rounded-lg border border-zinc-200/90 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap text-[12px]">
          <span className="font-semibold text-zinc-900">处理流水线</span>
          <span className="h-3.5 w-px bg-zinc-200" />
          <div className="flex items-center gap-2 text-zinc-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-zinc-100 text-zinc-700 text-[10px] font-semibold flex items-center justify-center">1</span>
              去重校验
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-zinc-300" />
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-zinc-100 text-zinc-700 text-[10px] font-semibold flex items-center justify-center">2</span>
              硬规则过滤 (0 Token)
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-zinc-300" />
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-[#edf3ff] text-[#0052d9] text-[10px] font-semibold flex items-center justify-center">3</span>
              语义打分与跨岗匹配
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-zinc-300" />
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-zinc-100 text-zinc-700 text-[10px] font-semibold flex items-center justify-center">4</span>
              全量入库与分表同步
            </span>
          </div>
        </div>

        <button
          onClick={handleRunMockBatch}
          disabled={batchLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] disabled:opacity-50 rounded-md transition cursor-pointer"
        >
          {batchLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> 正在同步并筛选 6 份简历...
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5" /> 同步官网 / 邮箱新投递 (模拟 6 份)
            </>
          )}
        </button>
      </div>

      {/* Live Batch Result Table (Only shown when executions happened) */}
      {batchResults.length > 0 && (
        <div className="bg-white rounded-lg border border-zinc-200/90 overflow-hidden">
          <div className="px-5 py-3 border-b border-zinc-200/80 flex items-center justify-between bg-[#fafafa]">
            <div className="text-[13px] font-semibold text-zinc-900">
              本次筛选批次明细 <span className="text-zinc-400 font-normal ml-1">({batchResults.length} 条)</span>
            </div>
            <button
              onClick={() => onSwitchTab('docs')}
              className="text-[12px] font-medium text-[#0052d9] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              在候选人花名册中查看 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-zinc-200/80 text-zinc-500 bg-white">
                  <th className="py-2.5 px-4 font-medium">候选人</th>
                  <th className="py-2.5 px-3 font-medium">投递岗位</th>
                  <th className="py-2.5 px-3 font-medium">拦截 / 决策层</th>
                  <th className="py-2.5 px-3 font-medium">匹配分</th>
                  <th className="py-2.5 px-3 font-medium">写入目标视图</th>
                  <th className="py-2.5 px-3 font-medium">摘要与转岗建议</th>
                  <th className="py-2.5 px-4 font-medium text-right">Token</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {batchResults.map((r, idx) => {
                  if (r.status === 'duplicate') {
                    return (
                      <tr key={idx} className="bg-zinc-50/50 text-zinc-500">
                        <td className="py-2.5 px-4 font-medium text-zinc-700">{r.name}</td>
                        <td className="py-2.5 px-3">-</td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-600 text-[11px]">重复拦截</span>
                        </td>
                        <td className="py-2.5 px-3">-</td>
                        <td className="py-2.5 px-3">已跳过写入</td>
                        <td className="py-2.5 px-3">{r.message}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">0</td>
                      </tr>
                    );
                  }
                  const c = r.candidate;
                  const isPass = c.sheet_type === 'active';
                  const isTransfer = c.stage === 'AI推荐转岗待确认';
                  return (
                    <tr
                      key={c.id}
                      onClick={() => onSelectCandidate(c)}
                      className="hover:bg-[#f5f8ff] cursor-pointer transition"
                    >
                      <td className="py-2.5 px-4 font-medium text-zinc-900">{c.name}</td>
                      <td className="py-2.5 px-3 text-zinc-600">{jdMap[c.target_jd_id]}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                            !c.verify_passed
                              ? 'bg-zinc-100 text-zinc-700'
                              : isPass
                              ? 'bg-emerald-50 text-emerald-700'
                              : isTransfer
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {c.stage}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold tabular-nums text-zinc-900">
                        {c.verify_passed ? c.llm_score : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-600">
                        {isPass ? 'Sheet 1 · 活跃推进表' : 'Sheet 2 · 归档复核表'}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-600 max-w-md truncate">
                        {isTransfer && c.transfer_jd_id
                          ? `建议转岗至「${jdMap[c.transfer_jd_id]}」：${c.transfer_reason}`
                          : c.llm_summary}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-zinc-500">{c.llm_tokens_used}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Split: Upload Form (4 cols) + JD Hard Rules Table (8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Manual / Internal Referral Resume Upload */}
        <div className="lg:col-span-4 bg-white rounded-lg border border-zinc-200/90 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[13px] font-semibold text-zinc-900">单份简历导入 / 内推测试</h2>
            <div className="inline-flex rounded-md bg-zinc-100 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setUploadMode('file')}
                className={`px-2 py-1 rounded font-medium cursor-pointer ${
                  uploadMode === 'file' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
                }`}
              >
                本地文件
              </button>
              <button
                type="button"
                onClick={() => setUploadMode('text')}
                className={`px-2 py-1 rounded font-medium cursor-pointer ${
                  uploadMode === 'text' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
                }`}
              >
                文本粘贴
              </button>
            </div>
          </div>

          <form onSubmit={handleSingleSubmit} className="space-y-3.5 text-[12px]">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-zinc-500 mb-1">目标岗位</label>
                <select
                  value={selectedJdId}
                  onChange={(e) => setSelectedJdId(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
                >
                  {jds.map((jd) => (
                    <option key={jd.id} value={jd.id}>
                      {jd.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">来源渠道</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
                >
                  <option value="企微内推">企微内推</option>
                  <option value="官网投递">官网投递</option>
                  <option value="HR邮箱(Boss)">HR邮箱(Boss)</option>
                  <option value="HR邮箱(猎聘)">HR邮箱(猎聘)</option>
                </select>
              </div>
            </div>

            {uploadMode === 'file' ? (
              <label className="flex flex-col items-center justify-center border border-dashed border-zinc-300 hover:border-[#0052d9] rounded-md p-6 cursor-pointer bg-[#fafafa] transition">
                <Upload className="w-5 h-5 text-zinc-400 mb-1.5" strokeWidth={1.75} />
                <span className="text-[12px] font-medium text-zinc-700">
                  {selectedFile ? selectedFile.name : '点击上传 PDF / DOCX / TXT 简历'}
                </span>
                <span className="text-[11px] text-zinc-400 mt-1">自动抽取字段并执行两层筛选</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>
            ) : (
              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="粘贴候选人简历全文，如：王思远，硕士，3年Python与LLM应用开发经验，北京，期望30K..."
                className="w-full px-3 py-2 bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
              />
            )}

            <button
              type="submit"
              disabled={submittingSingle}
              className="w-full py-2 font-medium text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 rounded-md transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {submittingSingle ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 正在解析与筛选...
                </>
              ) : (
                <>
                  <FileText className="w-3.5 h-3.5" /> 提交并入库筛选
                </>
              )}
            </button>
          </form>
        </div>

        {/* JD Library & Hard Constraint Thresholds */}
        <div className="lg:col-span-8 bg-white rounded-lg border border-zinc-200/90 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-200/80 flex items-center justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-zinc-900">在招岗位与硬规则门槛（Layer 1 Verify）</h2>
              <p className="text-[11px] text-zinc-400 mt-0.5">仅针对客观任职条件做前置校验，不通过的简历直接归档以节省模型调用成本</p>
            </div>
          </div>

          <div className="divide-y divide-zinc-100">
            {jds.map((jd) => {
              const isEditing = editingJdId === jd.id;
              return (
                <div key={jd.id} className="p-4 hover:bg-[#fafafa] transition">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-zinc-900">{jd.title}</span>
                        <span className="text-[11px] text-zinc-500">{jd.department}</span>
                        <span className="text-[11px] px-1.5 py-0.2 rounded bg-zinc-100 text-zinc-600 tabular-nums">
                          HC {jd.hc}
                        </span>
                      </div>
                      <p className="text-[12px] text-zinc-500 mt-1 leading-relaxed">{jd.description}</p>
                    </div>
                    {!isEditing ? (
                      <button
                        onClick={() => startEditJd(jd)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-zinc-600 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-md shrink-0 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" /> 调整门槛
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => saveJdRules(jd.id)}
                          className="p-1.5 text-white bg-[#0052d9] rounded-md cursor-pointer"
                          title="保存"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setEditingJdId(null)}
                          className="p-1.5 text-zinc-600 bg-zinc-100 rounded-md cursor-pointer"
                          title="取消"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {!isEditing ? (
                    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-zinc-600">
                      <span>城市：<strong className="font-medium text-zinc-900">{jd.city}</strong></span>
                      <span>学历：<strong className="font-medium text-zinc-900">≥{jd.required_education}</strong></span>
                      <span>年限：<strong className="font-medium text-zinc-900 tabular-nums">≥{jd.min_years}年</strong></span>
                      <span>薪资上限：<strong className="font-medium text-zinc-900 tabular-nums">{jd.max_salary_k}K</strong></span>
                      <span>
                        必备技能：
                        <span className="ml-1 inline-flex gap-1">
                          {jd.must_have_skills.map((sk) => (
                            <span key={sk} className="px-1.5 py-0.2 rounded bg-[#edf3ff] text-[#0052d9] font-medium">
                              {sk}
                            </span>
                          ))}
                        </span>
                      </span>
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 text-[12px]">
                      <input
                        value={jdDraft.city}
                        onChange={(e) => setJdDraft({ ...jdDraft, city: e.target.value })}
                        className="px-2 py-1 bg-white border border-zinc-300 rounded"
                        placeholder="城市"
                      />
                      <select
                        value={jdDraft.required_education}
                        onChange={(e) => setJdDraft({ ...jdDraft, required_education: e.target.value })}
                        className="px-2 py-1 bg-white border border-zinc-300 rounded"
                      >
                        <option value="大专">大专</option>
                        <option value="本科">本科</option>
                        <option value="硕士">硕士</option>
                      </select>
                      <input
                        type="number"
                        value={jdDraft.min_years}
                        onChange={(e) => setJdDraft({ ...jdDraft, min_years: e.target.value })}
                        className="px-2 py-1 bg-white border border-zinc-300 rounded"
                        placeholder="最低年限"
                      />
                      <input
                        type="number"
                        value={jdDraft.max_salary_k}
                        onChange={(e) => setJdDraft({ ...jdDraft, max_salary_k: e.target.value })}
                        className="px-2 py-1 bg-white border border-zinc-300 rounded"
                        placeholder="预算(K)"
                      />
                      <input
                        value={jdDraft.must_have_skills}
                        onChange={(e) => setJdDraft({ ...jdDraft, must_have_skills: e.target.value })}
                        className="px-2 py-1 bg-white border border-zinc-300 rounded"
                        placeholder="技能逗号分隔"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
