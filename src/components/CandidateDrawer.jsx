import React from 'react';
import { X } from 'lucide-react';

export default function CandidateDrawer({ candidate, jds, onClose }) {
  if (!candidate) return null;
  const jdMap = Object.fromEntries(jds.map((j) => [j.id, j.title]));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25">
      <div className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-zinc-200 flex flex-col">
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold text-zinc-900">{candidate.name}</h3>
              <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-100 text-zinc-700">
                {candidate.stage}
              </span>
            </div>
            <p className="text-[12px] text-zinc-500 mt-0.5">
              {jdMap[candidate.current_jd_id] || candidate.current_jd_id} · {candidate.channel} · {candidate.phone || '未留电话'}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-zinc-400 hover:bg-zinc-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-[12px]">
          <div className="grid grid-cols-2 border border-zinc-200 rounded-md divide-x divide-zinc-200">
            <div className="p-3">
              <div className="text-[11px] text-zinc-400">基本信息</div>
              <div className="font-medium text-zinc-900 mt-0.5">
                {candidate.education} · {candidate.years_exp}年 · {candidate.city}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-zinc-400">期望薪资 / 匹配评分</div>
              <div className="font-medium text-zinc-900 mt-0.5 tabular-nums">
                {candidate.expected_salary_k}K / <span className="text-[#0052d9]">{candidate.llm_score} 分</span>
              </div>
            </div>
          </div>

          {candidate.skills?.length > 0 && (
            <div>
              <div className="text-[11px] font-medium text-zinc-500 mb-1.5">提取技能标签</div>
              <div className="flex flex-wrap gap-1.5">
                {candidate.skills.map((s) => (
                  <span key={s} className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-700">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-md border border-zinc-200 bg-[#fafafa] space-y-1.5">
            <div className="font-semibold text-zinc-900">
              Layer 1 硬规则校验：
              <span className={candidate.verify_passed ? 'text-emerald-700' : 'text-rose-600'}>
                {candidate.verify_passed ? ' 通过' : ' 拦截 (0 Token)'}
              </span>
            </div>
            {!candidate.verify_passed && candidate.verify_reasons?.length > 0 && (
              <ul className="list-disc pl-4 text-rose-700 space-y-0.5">
                {candidate.verify_reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="p-3.5 rounded-md border border-zinc-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-900">Layer 2 语义匹配评估</span>
              <span className="text-[11px] text-zinc-400 tabular-nums">{candidate.llm_tokens_used} tokens</span>
            </div>
            <p className="text-zinc-600 leading-relaxed">{candidate.llm_summary}</p>

            {candidate.llm_strengths?.length > 0 && (
              <div>
                <div className="text-[11px] font-medium text-zinc-500 mb-1">优势项</div>
                <ul className="list-disc pl-4 text-zinc-700 space-y-0.5">
                  {candidate.llm_strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {candidate.llm_risks?.length > 0 && (
              <div>
                <div className="text-[11px] font-medium text-zinc-500 mb-1">待考察项</div>
                <ul className="list-disc pl-4 text-zinc-700 space-y-0.5">
                  {candidate.llm_risks.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {candidate.transfer_jd_id && (
              <div className="p-2.5 rounded bg-amber-50 border border-amber-200/80 text-amber-900">
                <strong>建议转岗：{jdMap[candidate.transfer_jd_id]}</strong>
                <div className="mt-0.5">{candidate.transfer_reason}</div>
              </div>
            )}
          </div>

          {candidate.interview_notes && (
            <div className="p-3.5 rounded-md border border-zinc-200 space-y-1">
              <div className="font-semibold text-zinc-900">面试跟踪记录</div>
              <div className="text-[11px] text-zinc-400">
                面试官：{candidate.interviewer || '-'} · 时间：{candidate.interview_time || '-'}
              </div>
              <p className="text-zinc-700 leading-relaxed pt-1">{candidate.interview_notes}</p>
            </div>
          )}

          <div className="p-3.5 rounded-md border border-zinc-200 bg-[#fafafa] space-y-1.5">
            <div className="font-semibold text-zinc-700">原始简历快照</div>
            <p className="text-zinc-600 whitespace-pre-wrap leading-relaxed">{candidate.raw_resume_text}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
