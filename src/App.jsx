import React, { useState, useEffect, useCallback } from 'react';
import {
  Inbox,
  Table2,
  MessageSquare,
  BarChart2,
  Settings,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
  ChevronRight,
} from 'lucide-react';
import { api } from './api.js';
import IngestionPanel from './components/IngestionPanel.jsx';
import TencentDocsPanel from './components/TencentDocsPanel.jsx';
import WeComEventPanel from './components/WeComEventPanel.jsx';
import AnalyticsPanel from './components/AnalyticsPanel.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import CandidateDrawer from './components/CandidateDrawer.jsx';

const NAV_ITEMS = [
  { id: 'ingest', label: '简历收件与初筛', desc: '采集接入与两层过滤', icon: Inbox },
  { id: 'docs', label: '候选人花名册', desc: '腾讯文档多视图同步', icon: Table2 },
  { id: 'wecom', label: '企微群与邮件联动', desc: '双驱动跟踪与回执', icon: MessageSquare },
  { id: 'analytics', label: '招聘数据看板', desc: '转化漏斗与问答参谋', icon: BarChart2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('docs');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [toast, setToast] = useState(null);

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && Date.now() - prev.id >= 4000 ? null : prev));
    }, 4300);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const res = await api.bootstrap();
      setData(res);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReset = async () => {
    if (!window.confirm('确认重置当前演示数据为初始状态？')) return;
    try {
      await api.resetDemo();
      await loadData();
      notify('演示数据已重置', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  if (loading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f5f6f8] text-zinc-500 gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin text-[#0052d9]" /> 加载工作台中...
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const pendingArchiveCount = data.candidates.filter(
    (c) => c.sheet_type === 'archive' && ['AI待确认淘汰', 'AI推荐转岗待确认'].includes(c.stage)
  ).length;

  return (
    <div className="min-h-screen bg-[#f5f6f8] text-zinc-900 flex">
      {/* Left Workspace Sidebar (Enterprise Rail) */}
      <aside className="w-[228px] shrink-0 bg-white border-r border-zinc-200/90 flex flex-col justify-between sticky top-0 h-screen">
        <div>
          {/* Workspace Brand Header */}
          <div className="h-[54px] px-4 border-b border-zinc-200/80 flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-[#0052d9] text-white font-semibold text-xs flex items-center justify-center tracking-tight">
              TC
            </div>
            <div className="leading-tight">
              <div className="text-[13px] font-semibold text-zinc-900 tracking-tight">云测招聘协同</div>
              <div className="text-[11px] text-zinc-400">Testin Recruiting Ops</div>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="p-2.5 space-y-0.5">
            <div className="px-2.5 pt-2 pb-1.5 text-[11px] font-medium text-zinc-400">工作台</div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-[13px] transition cursor-pointer ${
                    active
                      ? 'bg-[#edf3ff] text-[#0052d9] font-medium'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'docs' && data.analytics.kpis.overdueCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded text-[11px] font-medium tabular-nums bg-rose-50 text-rose-600 border border-rose-200/80">
                      {data.analytics.kpis.overdueCount}
                    </span>
                  )}
                  {item.id === 'ingest' && pendingArchiveCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded text-[11px] font-medium tabular-nums bg-amber-50 text-amber-700 border border-amber-200/80">
                      {pendingArchiveCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact Pipeline Status Summary */}
          <div className="mx-3 mt-4 p-3 rounded-md bg-[#f8f9fb] border border-zinc-200/70 space-y-2 text-[12px]">
            <div className="text-[11px] font-medium text-zinc-500">当前周期概况</div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">全量投递</span>
              <span className="font-semibold tabular-nums text-zinc-900">{data.analytics.kpis.totalResumes} 份</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">主表推进中</span>
              <span className="font-semibold tabular-nums text-[#0052d9]">{data.analytics.kpis.activeCount} 人</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">估算算力成本</span>
              <span className="font-semibold tabular-nums text-emerald-700">¥{data.analytics.kpis.estimatedCostCny}</span>
            </div>
          </div>
        </div>

        {/* Bottom System Controls */}
        <div className="p-3 border-t border-zinc-200/80 space-y-1.5">
          <button
            onClick={() => setShowSettings(true)}
            className="w-full px-2 py-1.5 rounded bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/70 flex items-center justify-between text-[11px] transition cursor-pointer"
            title="点击切换真实大模型 API 或本地 Mock 推理"
          >
            <span className="flex items-center gap-1.5 text-zinc-600 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  data.config.hasApiKey ? 'bg-emerald-500' : 'bg-[#0052d9]'
                }`}
              />
              <span className="font-mono truncate">
                {data.config.hasApiKey ? data.config.llmModel : '内置模拟推理'}
              </span>
            </span>
            <span className="text-zinc-400 shrink-0">
              {data.config.hasApiKey ? '真实 API' : 'Mock'}
            </span>
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-[12px] text-zinc-600 hover:text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" strokeWidth={1.75} /> 配置
            </button>
            <button
              onClick={handleReset}
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-[12px] text-zinc-600 hover:text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} /> 重置
            </button>
          </div>
        </div>
      </aside>

      {/* Right Main Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Crisp Sticky Top Header */}
        <header className="h-[54px] bg-white border-b border-zinc-200/90 px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-2 text-[13px]">
            <span className="text-zinc-400">招聘协同</span>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-300" />
            <h1 className="font-semibold text-zinc-900">{currentNav.label}</h1>
            <span className="hidden sm:inline text-zinc-400 text-[12px] ml-1">/ {currentNav.desc}</span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="./api/export/excel"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md transition"
            >
              <Download className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.75} />
              导出表格 (.xlsx)
            </a>
            {activeTab !== 'ingest' && (
              <button
                onClick={() => setActiveTab('ingest')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] rounded-md transition cursor-pointer"
              >
                导入 / 筛选简历
              </button>
            )}
          </div>
        </header>

        {/* View Content */}
        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'ingest' && (
            <IngestionPanel
              jds={data.jds}
              onRefresh={loadData}
              notify={notify}
              onSelectCandidate={setSelectedCandidate}
              onSwitchTab={setActiveTab}
            />
          )}
          {activeTab === 'docs' && (
            <TencentDocsPanel
              jds={data.jds}
              candidates={data.candidates}
              analytics={data.analytics}
              syncLogs={data.syncLogs}
              onRefresh={loadData}
              notify={notify}
              onSelectCandidate={setSelectedCandidate}
              onSwitchTab={setActiveTab}
            />
          )}
          {activeTab === 'wecom' && (
            <WeComEventPanel
              messages={data.messages}
              emails={data.emails}
              config={data.config}
              onRefresh={loadData}
              notify={notify}
            />
          )}
          {activeTab === 'analytics' && (
            <AnalyticsPanel
              analytics={data.analytics}
              onRefresh={loadData}
              notify={notify}
            />
          )}
        </main>
      </div>

      {/* Minimal Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm">
          <div
            className={`flex items-center gap-2 px-3.5 py-2.5 rounded-md shadow-md border text-[12px] font-medium ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-zinc-900 text-white border-zinc-800'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {showSettings && (
        <SettingsModal
          config={data.config}
          onClose={() => setShowSettings(false)}
          onSaved={loadData}
          notify={notify}
        />
      )}
      {selectedCandidate && (
        <CandidateDrawer
          candidate={selectedCandidate}
          jds={data.jds}
          onClose={() => setSelectedCandidate(null)}
        />
      )}
    </div>
  );
}
