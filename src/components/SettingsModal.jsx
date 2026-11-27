import React, { useState } from 'react';
import { X, Save } from 'lucide-react';
import { api } from '../api.js';

export default function SettingsModal({ config, onClose, onSaved, notify }) {
  const [form, setForm] = useState({
    llmBaseUrl: config.llmBaseUrl || '',
    llmApiKey: '',
    llmModel: config.llmModel || 'gpt-5.6-luna',
    wecomWebhookUrl: config.wecomWebhookUrl || '',
    smtpHost: config.smtpHost || '',
    smtpPort: config.smtpPort || 465,
    smtpUser: config.smtpUser || '',
    smtpPass: '',
    smtpFrom: config.smtpFrom || '',
  });
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form };
      if (!payload.llmApiKey) delete payload.llmApiKey;
      if (!payload.smtpPass) delete payload.smtpPass;
      await api.saveConfig(payload);
      notify('连接配置已保存', 'success');
      await onSaved();
      onClose();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="bg-white rounded-lg shadow-xl border border-zinc-200 w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 bg-[#fafafa]">
          <h3 className="text-[14px] font-semibold text-zinc-900">外部接口与通知通道配置</h3>
          <button onClick={onClose} className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4 text-[12px] max-h-[75vh] overflow-y-auto">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-900">大模型接口 (OpenAI 兼容)</span>
              {config.hasApiKey ? (
                <span className="text-[11px] text-emerald-700 font-mono">真实 API ({config.llmApiKeyPreview})</span>
              ) : (
                <span className="text-[11px] text-[#0052d9]">未填 Key，当前使用内置 Mock 推理</span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              未配置 API Key 时自动降级为内置 Mock 推理引擎（全流程免配置可用）；填入任意 OpenAI 兼容 Key 后自动切换为真实大模型。
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-zinc-500 mb-1">Base URL</label>
                <input
                  value={form.llmBaseUrl}
                  onChange={(e) => setForm({ ...form, llmBaseUrl: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Model ID</label>
                <input
                  value={form.llmModel}
                  onChange={(e) => setForm({ ...form, llmModel: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
                />
              </div>
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">API Key（留空保持当前配置）</label>
              <input
                type="password"
                value={form.llmApiKey}
                onChange={(e) => setForm({ ...form, llmApiKey: e.target.value })}
                className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
                placeholder="sk-..."
              />
            </div>
          </div>

          <div className="pt-3 border-t border-zinc-100 space-y-2">
            <span className="font-semibold text-zinc-900 block">企业微信群机器人 Webhook（可选）</span>
            <input
              value={form.wecomWebhookUrl}
              onChange={(e) => setForm({ ...form, wecomWebhookUrl: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md focus:outline-none focus:border-[#0052d9]"
              placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
            />
          </div>

          <div className="pt-3 border-t border-zinc-100 space-y-2">
            <span className="font-semibold text-zinc-900 block">SMTP 发信邮箱（可选，未填则走内置交互模拟箱）</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={form.smtpHost}
                onChange={(e) => setForm({ ...form, smtpHost: e.target.value })}
                className="px-2.5 py-1.5 border border-zinc-200 rounded-md"
                placeholder="smtp.qq.com"
              />
              <input
                value={form.smtpUser}
                onChange={(e) => setForm({ ...form, smtpUser: e.target.value })}
                className="px-2.5 py-1.5 border border-zinc-200 rounded-md"
                placeholder="邮箱账号"
              />
              <input
                type="password"
                value={form.smtpPass}
                onChange={(e) => setForm({ ...form, smtpPass: e.target.value })}
                className="px-2.5 py-1.5 border border-zinc-200 rounded-md"
                placeholder="SMTP 授权码"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-zinc-600 bg-zinc-100 hover:bg-zinc-200 rounded-md cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-medium text-white bg-[#0052d9] hover:bg-[#0044b5] disabled:opacity-50 rounded-md cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
