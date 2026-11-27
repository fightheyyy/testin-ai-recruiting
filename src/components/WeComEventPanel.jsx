import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Clock,
  Mail,
  Undo2,
  CheckCircle2,
  Loader2,
  Bell,
} from 'lucide-react';
import { api } from '../api.js';

const PRESET_MESSAGES = [
  '@招聘助手 林晓峰一面通过，AI Agent 工程落地能力强，约下周二下午2点二面，面试官换李架构',
  '@招聘助手 苏婉清二面表现优秀，建议推进已发Offer',
  '@招聘助手 目前哪个岗位卡点最多？',
  '中午一起去楼下吃拉面吗',
];

function cardAccentBorder(tone) {
  if (tone === 'emerald') return 'border-l-emerald-500';
  if (tone === 'amber') return 'border-l-amber-500';
  if (tone === 'rose') return 'border-l-rose-500';
  return 'border-l-[#0052d9]';
}

export default function WeComEventPanel({ messages, emails, config, onRefresh, notify }) {
  const [sender, setSender] = useState('张总监 (面试官)');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cronRunning, setCronRunning] = useState(false);
  const [busyEmailId, setBusyEmailId] = useState(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e) => {
    e?.preventDefault();
    if (!input.trim() || sending) return;
    setSending(true);
    try {
      const text = input.trim();
      setInput('');
      await api.sendWeComMessage(sender, text);
      await onRefresh();
      notify('消息已解析并同步至花名册', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleUndo = async (msgId) => {
    try {
      await api.undoWeComUpdate(msgId);
      await onRefresh();
      notify('已回滚该次自动更新', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleRunCron = async () => {
    setCronRunning(true);
    try {
      const res = await api.runOverdueCron();
      await onRefresh();
      notify(`巡检完成：标记 ${res.flaggedCount} 处超时卡点并已发送企微催办`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setCronRunning(false);
    }
  };

  const handleCandidateEmailAction = async (emailId, val, label) => {
    setBusyEmailId(emailId);
    try {
      await api.triggerEmailAction(emailId, val);
      await onRefresh();
      notify(`候选人已确认「${label}」，花名册已自动更新`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyEmailId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left 7 Cols: Authentic WeCom Desktop Client Look */}
      <div className="lg:col-span-7 bg-white rounded-lg border border-zinc-200/90 flex flex-col h-[680px] overflow-hidden">
        {/* Authentic WeCom Window Top Bar */}
        <div className="px-4 py-3 bg-white border-b border-zinc-200/90 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-[#2b65d9] text-white text-[11px] font-semibold flex items-center justify-center">
              群
            </div>
            <div>
              <div className="text-[13px] font-semibold text-zinc-900">云测招聘协同群 (6)</div>
              <div className="text-[11px] text-zinc-400">企业微信群机器人回调模拟 · 支持 @招聘助手 汇报面评或查数</div>
            </div>
          </div>
          <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-100 text-zinc-600">
            {config.wecomWebhookUrl ? 'Webhook 实时联动中' : '本地模拟通道'}
          </span>
        </div>

        {/* Chat Stream (WeCom #f3f4f6 canvas) */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#f3f4f6]">
          {messages.map((m) => {
            const isBot = m.role === 'bot';
            return (
              <div key={m.id} className={`flex ${isBot ? 'justify-start' : 'justify-end'}`}>
                <div className={`max-w-[82%] ${isBot ? '' : 'flex flex-col items-end'}`}>
                  <div className="flex items-center gap-2 mb-1 text-[11px] text-zinc-400">
                    <span className="text-zinc-500">{m.sender}</span>
                    <span className="tabular-nums">{m.created_at.slice(11, 16)}</span>
                    {m.pushed_to_real_wecom && (
                      <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 rounded">已推企微</span>
                    )}
                  </div>

                  {/* Authentic WeCom Bubble: White for bot, soft WeCom blue (#d9e8ff) with dark text for self */}
                  <div
                    className={`rounded-md px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap border ${
                      isBot
                        ? 'bg-white border-zinc-200/90 text-zinc-800'
                        : 'bg-[#d9e8ff] border-[#bed7ff] text-zinc-900'
                    }`}
                  >
                    {m.content}

                    {m.card && (
                      <div
                        className={`mt-2.5 p-2.5 rounded bg-[#fafafa] border border-zinc-200/80 border-l-[3px] ${cardAccentBorder(
                          m.card.tone
                        )} text-[12px]`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="font-semibold text-zinc-900">{m.card.title}</span>
                          {m.card.tag && (
                            <span className="px-1.5 py-0.2 rounded bg-white border border-zinc-200 text-[10px] text-zinc-600">
                              {m.card.tag}
                            </span>
                          )}
                        </div>
                        {Array.isArray(m.card.fields) && (
                          <div className="space-y-1 text-[11px] text-zinc-600">
                            {m.card.fields.map((f, idx) => (
                              <div key={idx} className="flex gap-1.5">
                                <span className="text-zinc-400 shrink-0">{f.label}：</span>
                                <span className="text-zinc-800">{f.value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isBot && m.hasUndo && (
                      <div className="mt-2 pt-2 border-t border-zinc-100 flex items-center justify-between text-[11px]">
                        <span className="text-zinc-400">已写入花名册</span>
                        {m.undone ? (
                          <span className="text-zinc-400">已撤销</span>
                        ) : (
                          <button
                            onClick={() => handleUndo(m.id)}
                            className="inline-flex items-center gap-1 font-medium text-rose-600 hover:underline cursor-pointer"
                          >
                            <Undo2 className="w-3 h-3" /> 撤销本次更新
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Quick Command Chips */}
        <div className="px-3.5 py-2 bg-white border-t border-zinc-200/80 flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[11px] text-zinc-400 shrink-0">快捷填入：</span>
          {PRESET_MESSAGES.map((txt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setInput(txt)}
              className="text-[11px] px-2 py-0.5 rounded bg-zinc-100 hover:bg-[#edf3ff] hover:text-[#0052d9] text-zinc-600 shrink-0 transition cursor-pointer"
            >
              {txt.slice(0, 20)}...
            </button>
          ))}
        </div>

        {/* Input Box */}
        <form onSubmit={handleSend} className="p-3 bg-white border-t border-zinc-200/80 flex items-center gap-2">
          <select
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            className="px-2 py-1.5 text-[12px] bg-[#fafafa] border border-zinc-200 rounded-md shrink-0 text-zinc-700"
          >
            <option value="张总监 (面试官)">张总监 (面试官)</option>
            <option value="李架构 (面试官)">李架构 (面试官)</option>
            <option value="HR 小陈">HR 小陈</option>
          </select>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="输入群聊消息，如：@招聘助手 林晓峰一面过，约周四下午3点二面"
            className="flex-1 px-3 py-1.5 text-[12px] bg-[#fafafa] border border-zinc-200 rounded-md focus:outline-none focus:bg-white focus:border-[#0052d9]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] disabled:opacity-40 rounded-md cursor-pointer shrink-0"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            发送
          </button>
        </form>
      </div>

      {/* Right 5 Cols: Cron & Email Event Center */}
      <div className="lg:col-span-5 space-y-4 flex flex-col h-[680px]">
        {/* Time-Driven Cron */}
        <div className="bg-white rounded-lg border border-zinc-200/90 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-[13px] font-semibold text-zinc-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-zinc-500" strokeWidth={1.75} /> 定时巡检任务（时间驱动）
              </h3>
              <p className="text-[12px] text-zinc-500 mt-1 leading-relaxed">
                每小时扫描面试结束 +1h 未出面评及停滞超 24h 的节点，自动在花名册标红并推送企微催办。
              </p>
            </div>
          </div>
          <button
            onClick={handleRunCron}
            disabled={cronRunning}
            className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-[12px] font-medium text-zinc-800 bg-[#fafafa] hover:bg-zinc-100 border border-zinc-200 rounded-md transition cursor-pointer"
          >
            {cronRunning ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> 巡检执行中...
              </>
            ) : (
              <>
                <Bell className="w-3.5 h-3.5 text-rose-600" /> 立即运行定时超时巡检
              </>
            )}
          </button>
        </div>

        {/* Event-Driven Email Outbox */}
        <div className="bg-white rounded-lg border border-zinc-200/90 flex-1 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200/80 bg-[#fafafa]">
            <h3 className="text-[13px] font-semibold text-zinc-900 flex items-center gap-1.5">
              <Mail className="w-4 h-4 text-zinc-500" strokeWidth={1.75} /> 邮件事件中心 ({emails.length})
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              可在下方以候选人视角点选面试时段或确认转岗，验证事件驱动自动改表
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {emails.map((em) => (
              <div key={em.id} className="p-3 rounded-md border border-zinc-200/80 bg-[#fafafa] text-[12px] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.2 rounded bg-white border border-zinc-200 text-[10px] font-medium text-zinc-600">
                      {em.email_type === 'interview_invite'
                        ? '约面邀约'
                        : em.email_type === 'transfer_offer'
                        ? '转岗推荐'
                        : '进度反馈'}
                    </span>
                    <span className="font-semibold text-zinc-900">{em.candidate_name}</span>
                  </div>
                  <span className="text-[11px] text-zinc-400">
                    {em.status === 'real_sent' ? 'SMTP 已发' : em.status === 'candidate_replied' ? '已回复' : '已发送'}
                  </span>
                </div>
                <div className="font-medium text-zinc-800">{em.subject}</div>
                <p className="text-[11px] text-zinc-500 leading-relaxed">{em.body}</p>

                {Array.isArray(em.action_options) && em.action_options.length > 0 && (
                  <div className="pt-2 border-t border-zinc-200/70">
                    {em.action_taken ? (
                      <div className="inline-flex items-center gap-1 text-emerald-700 font-medium text-[11px]">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 已确认：{em.action_taken}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-zinc-400 mr-1">模拟候选人响应：</span>
                        {em.action_options.map((opt) => (
                          <button
                            key={opt.value}
                            disabled={busyEmailId === em.id}
                            onClick={() => handleCandidateEmailAction(em.id, opt.value, opt.label)}
                            className="px-2 py-1 rounded bg-white hover:bg-[#edf3ff] hover:text-[#0052d9] hover:border-[#0052d9] border border-zinc-200 text-zinc-700 text-[11px] font-medium cursor-pointer transition"
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {emails.length === 0 && (
              <div className="py-12 text-center text-[12px] text-zinc-400">
                暂无发信记录，在花名册点击「发约面邮件」或「批量发信」后可在此交互。
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
