import React, { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Send, Loader2, FileText } from 'lucide-react';
import { api } from '../api.js';

const PIE_COLORS = ['#0052d9', '#3b82f6', '#0ea5e9', '#10b981', '#f59e0b', '#94a3b8'];

const QUICK_QUESTIONS = [
  '目前哪个岗位最缺人，卡点在哪里？',
  '对比各招聘渠道转化率，给一条投放建议',
  '淘汰简历的主要原因是什么？JD 需要怎么调？',
];

export default function AnalyticsPanel({ analytics, onRefresh, notify }) {
  const [question, setQuestion] = useState('');
  const [qaHistory, setQaHistory] = useState([]);
  const [asking, setAsking] = useState(false);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefing, setBriefing] = useState('');

  const { kpis, funnel, channelRoi, jdProgress, rejectionReasons } = analytics;

  const handleAsk = async (qText) => {
    const q = (qText ?? question).trim();
    if (!q || asking) return;
    setAsking(true);
    setQuestion('');
    try {
      const res = await api.askAiCopilot(q);
      setQaHistory((prev) => [{ q, a: res.answer }, ...prev]);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setAsking(false);
    }
  };

  const handleGenerateBriefing = async () => {
    setBriefingLoading(true);
    try {
      const res = await api.generateBriefing();
      setBriefing(res.briefing);
      await onRefresh();
      notify('每日招聘简报已生成并同步推送企微群', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBriefingLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Unified Flat KPI Strip (Enterprise Style) */}
      <div className="bg-white rounded-lg border border-zinc-200/90 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-zinc-200/80">
        <div className="p-4">
          <div className="text-[11px] text-zinc-500">全量简历投递</div>
          <div className="text-2xl font-semibold tabular-nums text-zinc-900 mt-1">{kpis.totalResumes}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">中心库 100% 记录</div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-zinc-500">初筛入主表率</div>
          <div className="text-2xl font-semibold tabular-nums text-[#0052d9] mt-1">{kpis.passRate}%</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            活跃 {kpis.activeCount} / 归档 {kpis.archiveCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-zinc-500">推荐转岗盘活</div>
          <div className="text-2xl font-semibold tabular-nums text-zinc-900 mt-1">{kpis.transferCount}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">跨岗位语义匹配</div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-zinc-500">超时流程卡点</div>
          <div className={`text-2xl font-semibold tabular-nums mt-1 ${kpis.overdueCount > 0 ? 'text-rose-600' : 'text-zinc-900'}`}>
            {kpis.overdueCount}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">超过 24h 待跟进</div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-zinc-500">估算节省工时</div>
          <div className="text-2xl font-semibold tabular-nums text-zinc-900 mt-1">{kpis.savedMinutes}m</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">约 {(kpis.savedMinutes / 60).toFixed(1)} 小时人工</div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-zinc-500">累计模型成本</div>
          <div className="text-2xl font-semibold tabular-nums text-emerald-700 mt-1">¥{kpis.estimatedCostCny}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">硬筛拦截省 {kpis.verifyRejected} 次</div>
        </div>
      </div>

      {/* Charts 2x2 Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-lg border border-zinc-200/90 p-5">
          <div className="text-[13px] font-semibold text-zinc-900">全链路转化漏斗</div>
          <div className="text-[11px] text-zinc-400 mt-0.5 mb-4">基于中心库全量数据实时聚合</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnel} layout="vertical" margin={{ top: 4, right: 24, left: 16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={{ stroke: '#e4e4e7' }} tickLine={false} />
                <YAxis dataKey="stage" type="category" width={100} tick={{ fontSize: 11, fill: '#3f3f46' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ fontSize: '12px', borderRadius: '6px', border: '1px solid #e4e4e7' }}
                  formatter={(val, _name, props) => [`${val} 人（总转化 ${props.payload.conversionRate}%）`, '数量']}
                />
                <Bar dataKey="count" fill="#0052d9" radius={[0, 3, 3, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-zinc-200/90 p-5">
          <div className="text-[13px] font-semibold text-zinc-900">淘汰与分流原因归因</div>
          <div className="text-[11px] text-zinc-400 mt-0.5 mb-4">用于复盘 JD 门槛与薪资预算匹配度</div>
          <div className="h-60">
            {rejectionReasons.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={rejectionReasons}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    {rejectionReasons.map((_entry, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px', border: '1px solid #e4e4e7' }} formatter={(val) => [`${val} 份`, '数量']} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-[12px] text-zinc-400">暂无淘汰数据</div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-zinc-200/90 p-5">
          <div className="text-[13px] font-semibold text-zinc-900">渠道投递与有效转化对比</div>
          <div className="text-[11px] text-zinc-400 mt-0.5 mb-4">评估各渠道简历有效率与进面质量</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channelRoi} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                <XAxis dataKey="channel" tick={{ fontSize: 11, fill: '#52525b' }} axisLine={{ stroke: '#e4e4e7' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px', border: '1px solid #e4e4e7' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="total" name="总投递" fill="#d4d4d8" radius={[3, 3, 0, 0]} barSize={16} />
                <Bar dataKey="passed" name="通过初筛" fill="#0052d9" radius={[3, 3, 0, 0]} barSize={16} />
                <Bar dataKey="interviews" name="进入面试" fill="#10b981" radius={[3, 3, 0, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-zinc-200/90 p-5">
          <div className="text-[13px] font-semibold text-zinc-900">各岗位 HC 完成进度</div>
          <div className="text-[11px] text-zinc-400 mt-0.5 mb-4">对比目标 HC、活跃推进池与已入职人数</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={jdProgress} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                <XAxis dataKey="title" tick={{ fontSize: 11, fill: '#52525b' }} axisLine={{ stroke: '#e4e4e7' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px', border: '1px solid #e4e4e7' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="hc" name="目标 HC" fill="#d4d4d8" radius={[3, 3, 0, 0]} barSize={18} />
                <Bar dataKey="activeCount" name="活跃推进池" fill="#0052d9" radius={[3, 3, 0, 0]} barSize={18} />
                <Bar dataKey="hired" name="已入职" fill="#10b981" radius={[3, 3, 0, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Briefing & Natural Language Data Query */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white rounded-lg border border-zinc-200/90 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="text-[13px] font-semibold text-zinc-900 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-zinc-500" strokeWidth={1.75} /> 每日招聘简报
            </div>
            <button
              onClick={handleGenerateBriefing}
              disabled={briefingLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] disabled:opacity-50 rounded-md cursor-pointer"
            >
              {briefingLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              生成并推送企微群
            </button>
          </div>
          <div className="flex-1 rounded-md bg-[#fafafa] border border-zinc-200/80 p-3.5 text-[12px] text-zinc-700 whitespace-pre-wrap leading-relaxed min-h-[168px]">
            {briefing || '点击右上角按钮，系统将基于当前实时统计快照生成管理层简报并同步发送至企微协同群。'}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-lg border border-zinc-200/90 p-5 flex flex-col">
          <div className="text-[13px] font-semibold text-zinc-900 mb-2.5">实时数据问答</div>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {QUICK_QUESTIONS.map((q, idx) => (
              <button
                key={idx}
                onClick={() => handleAsk(q)}
                disabled={asking}
                className="text-[11px] px-2.5 py-1 rounded bg-zinc-100 hover:bg-[#edf3ff] hover:text-[#0052d9] text-zinc-600 transition cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="flex gap-2 mb-3"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="输入想查询的招聘数据问题..."
              className="flex-1 px-3 py-1.5 text-[12px] bg-[#fafafa] border border-zinc-200 rounded-md focus:outline-none focus:bg-white focus:border-[#0052d9]"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 rounded-md cursor-pointer"
            >
              {asking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              查询
            </button>
          </form>

          <div className="space-y-2.5 max-h-52 overflow-y-auto">
            {qaHistory.map((item, idx) => (
              <div key={idx} className="p-3 rounded-md bg-[#fafafa] border border-zinc-200/80 text-[12px] space-y-1">
                <div className="font-medium text-zinc-900">问：{item.q}</div>
                <div className="text-zinc-600 whitespace-pre-wrap leading-relaxed">{item.a}</div>
              </div>
            ))}
            {qaHistory.length === 0 && (
              <div className="py-8 text-center text-[12px] text-zinc-400">
                可直接用自然语言查询转化率、渠道质量与卡点分布
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
