/**
 * Bangkok University AI Assistant - Floating Web Chat Widget
 * Single-file standalone widget with Shadow DOM encapsulation and SSE streaming.
 */
(function() {
  'use strict';

  // Prevent multiple initializations on the same page
  if (window.__BU_CHAT_WIDGET_INITIALIZED__) return;
  window.__BU_CHAT_WIDGET_INITIALIZED__ = true;

  // Resolve configuration from <script> data attributes or window.BUChatConfig
  const currentScript = document.currentScript || (function() {
    const scripts = document.getElementsByTagName('script');
    for (let i = scripts.length - 1; i >= 0; i--) {
      if (scripts[i].src && scripts[i].src.includes('widget.js')) return scripts[i];
    }
    return null;
  })();

  const globalConfig = window.BUChatConfig || {};
  let defaultApiBase = '';
  if (currentScript && currentScript.src) {
    try {
      const parsedUrl = new URL(currentScript.src);
      defaultApiBase = parsedUrl.origin;
    } catch (e) {}
  }

  const resolvedTitle = (currentScript && currentScript.getAttribute('data-title')) || globalConfig.title || 'Chat.RAST';

  const CONFIG = {
    apiBase: (currentScript && currentScript.getAttribute('data-api-base')) || globalConfig.apiBase || defaultApiBase || window.location.origin,
    title: resolvedTitle,
    subtitle: (currentScript && currentScript.getAttribute('data-subtitle')) || globalConfig.subtitle || 'พร้อมช่วยเหลือ 24 ชั่วโมง',
    welcomeMessage: (currentScript && currentScript.getAttribute('data-welcome')) || globalConfig.welcomeMessage || 'สวัสดีครับ! ผมคือ Chat.RAST ผู้ช่วยอัจฉริยะของสมาคมวิทยุสมัครเล่นแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (RAST) สามารถเลือกหัวข้อแนะนำด้านล่าง หรือพิมพ์คำถามที่ต้องการได้เลยครับ',
    tooltip: (currentScript && currentScript.getAttribute('data-tooltip')) || globalConfig.tooltip || `ถามคำถามกับ ${resolvedTitle} ได้ที่นี่`,
    disclaimer: (currentScript && currentScript.getAttribute('data-disclaimer')) || globalConfig.disclaimer || `${resolvedTitle} • อาจมีความคลาดเคลื่อน กรุณาตรวจสอบอีกครั้ง`,
    themeColor: (currentScript && currentScript.getAttribute('data-theme')) || globalConfig.themeColor || '#003366',
    position: (currentScript && currentScript.getAttribute('data-position')) || globalConfig.position || 'bottom-right',
    launcherImage: (currentScript && currentScript.getAttribute('data-launcher-image')) || globalConfig.launcherImage || '',
    avatarImage: (currentScript && currentScript.getAttribute('data-avatar-image')) || globalConfig.avatarImage || '',
    suggestionChips: globalConfig.suggestionChips || [
      'การสมัครสมาชิก RAST',
      'การต่ออายุใบอนุญาต',
      'ตารางความถี่และรีพีทเตอร์',
      'ติดต่อสมาคม'
    ]
  };

  // Session ID Management in localStorage
  function getSessionId() {
    const storageKey = 'bu_chat_session_id';
    let sid = localStorage.getItem(storageKey);
    if (!sid) {
      sid = 'bu_' + (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Math.random().toString(36).substring(2, 10) + Date.now().toString(36));
      localStorage.setItem(storageKey, sid);
    }
    return sid;
  }

  const sessionId = getSessionId();
  const historyStorageKey = 'bu_chat_history_' + sessionId;

  function loadLocalHistory() {
    try {
      const data = localStorage.getItem(historyStorageKey);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalHistory(history) {
    try {
      localStorage.setItem(historyStorageKey, JSON.stringify(history.slice(-50)));
    } catch (e) {}
  }

  // Safe Lightweight Markdown Parser
  function renderMarkdown(text) {
    if (!text) return '';
    // 1. Escape HTML
    let escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');

    // 2. Code blocks (inline code)
    escaped = escaped.replace(/`([^`]+)`/g, '<code class="bu-code">$1</code>');

    // 3. Bold (**text**)
    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // 4. Italic (*text*)
    escaped = escaped.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // 5. Autolink URLs (http, https, line.me)
    escaped = escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="bu-link">$1</a>');

    // 6. Bullet lists
    const lines = escaped.split('\n');
    let inList = false;
    let formatted = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const matchBullet = line.match(/^(\s*)[•\-\*]\s+(.*)$/);
      const matchNumber = line.match(/^(\s*)\d+\.\s+(.*)$/);

      if (matchBullet) {
        if (!inList) {
          formatted.push('<ul class="bu-list">');
          inList = true;
        }
        formatted.push('<li>' + matchBullet[2] + '</li>');
      } else if (matchNumber) {
        if (inList) {
          formatted.push('</ul>');
          inList = false;
        }
        formatted.push('<div class="bu-num-item"><span class="bu-num-bullet">' + (line.match(/^\d+/)[0]) + '.</span> ' + matchNumber[2] + '</div>');
      } else {
        if (inList) {
          formatted.push('</ul>');
          inList = false;
        }
        if (line.trim().length === 0) {
          formatted.push('<div class="bu-spacing"></div>');
        } else {
          formatted.push('<p class="bu-paragraph">' + line + '</p>');
        }
      }
    }
    if (inList) formatted.push('</ul>');

    return formatted.join('');
  }

  // Inject Styles into Shadow DOM
  const STYLES = `
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Sarabun", Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    :host {
      all: initial;
      position: fixed;
      z-index: 2147483647;
      ${CONFIG.position === 'bottom-left' ? 'left: 20px;' : 'right: 20px;'}
      bottom: 20px;
      touch-action: none;
    }

    .bu-launcher-wrap {
      position: relative;
      display: inline-block;
    }

    .bu-dismiss-btn {
      position: absolute;
      top: -6px;
      right: -6px;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: #1e293b;
      color: #ffffff;
      border: 2px solid #ffffff;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transform: scale(0.8);
      transition: opacity 0.2s ease, transform 0.2s ease, background 0.2s ease;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
      z-index: 2;
      padding: 0;
    }

    .bu-launcher-wrap:hover .bu-dismiss-btn,
    .bu-dismiss-btn:focus-visible {
      opacity: 1;
      transform: scale(1);
    }

    .bu-dismiss-btn:hover {
      background: #ef4444;
    }

    .bu-open .bu-dismiss-btn {
      opacity: 0 !important;
      pointer-events: none;
    }

    @media (hover: none) {
      .bu-dismiss-btn {
        opacity: 0.85;
        transform: scale(1);
      }
    }

    /* Floating Launcher Button */
    .bu-launcher {
      width: 60px;
      height: 60px;
      border-radius: 50%;
      background: linear-gradient(135deg, ${CONFIG.themeColor} 0%, #0055a5 100%);
      color: #ffffff;
      box-shadow: 0 8px 24px rgba(0, 51, 102, 0.35);
      border: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275), box-shadow 0.25s ease;
      outline: none;
      user-select: none;
      position: relative;
      overflow: hidden;
      padding: 0;
    }

    .bu-launcher:hover {
      transform: scale(1.08);
      box-shadow: 0 12px 30px rgba(0, 51, 102, 0.45);
    }

    .bu-launcher:active {
      transform: scale(0.95);
    }

    .bu-launcher svg {
      width: 28px;
      height: 28px;
      fill: currentColor;
      transition: transform 0.3s ease, opacity 0.3s ease;
    }

    .bu-launcher img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 50%;
      display: block;
      transition: transform 0.3s ease, opacity 0.3s ease;
    }

    .bu-icon-open {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: transform 0.3s ease, opacity 0.3s ease;
    }

    .bu-icon-close {
      position: absolute;
      opacity: 0;
      transform: rotate(-90deg) scale(0.7);
    }

    .bu-open .bu-icon-open {
      opacity: 0;
      transform: rotate(90deg) scale(0.7);
    }

    .bu-open .bu-icon-close {
      opacity: 1;
      transform: rotate(0) scale(1);
    }

    /* Floating Tooltip Hint */
    .bu-tooltip {
      position: absolute;
      ${CONFIG.position === 'bottom-left' ? 'left: 72px;' : 'right: 72px;'}
      bottom: 12px;
      background: #ffffff;
      color: #1e293b;
      padding: 8px 14px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
      pointer-events: none;
      transition: opacity 0.3s ease, transform 0.3s ease;
      border: 1px solid #e2e8f0;
      animation: bu-pulse 3s infinite;
    }

    .bu-open .bu-tooltip {
      opacity: 0 !important;
      transform: translateY(10px) !important;
    }

    @keyframes bu-pulse {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-4px); }
    }

    /* Chat Window Container */
    .bu-chat-window {
      position: absolute;
      ${CONFIG.position === 'bottom-left' ? 'left: 0;' : 'right: 0;'}
      bottom: 76px;
      width: 380px;
      max-width: calc(100vw - 32px);
      height: 580px;
      max-height: calc(100vh - 100px);
      background: #ffffff;
      border-radius: 16px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18), 0 0 1px rgba(0, 0, 0, 0.15);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      opacity: 0;
      pointer-events: none;
      transform: translateY(20px) scale(0.96);
      transform-origin: ${CONFIG.position === 'bottom-left' ? 'bottom left' : 'bottom right'};
      transition: opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1), transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      border: 1px solid #e2e8f0;
    }

    .bu-open .bu-chat-window {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0) scale(1);
    }

    /* Header */
    .bu-header {
      cursor: grab;
      user-select: none;
      background: linear-gradient(135deg, ${CONFIG.themeColor} 0%, #0055a5 100%);
      color: #ffffff;
      padding: 14px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }

    .bu-header-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .bu-avatar {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.2);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      font-weight: bold;
      border: 1.5px solid rgba(255, 255, 255, 0.4);
      overflow: hidden;
      flex-shrink: 0;
    }

    .bu-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .bu-title-group {
      display: flex;
      flex-direction: column;
    }

    .bu-title {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: 0.2px;
    }

    .bu-subtitle {
      font-size: 12px;
      color: rgba(255, 255, 255, 0.85);
      display: flex;
      align-items: center;
      gap: 5px;
      margin-top: 1px;
    }

    .bu-online-badge {
      width: 7px;
      height: 7px;
      background-color: #22c55e;
      border-radius: 50%;
      display: inline-block;
    }

    .bu-header-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .bu-btn-icon {
      background: transparent;
      border: none;
      color: rgba(255, 255, 255, 0.8);
      cursor: pointer;
      padding: 6px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s, color 0.15s;
    }

    .bu-btn-icon:hover {
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
    }

    .bu-btn-icon svg {
      width: 18px;
      height: 18px;
      fill: currentColor;
    }

    /* Message Area */
    .bu-messages {
      flex: 1;
      padding: 16px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      background: #f8fafc;
      scroll-behavior: smooth;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
    }

    .bu-messages::-webkit-scrollbar {
      width: 6px;
    }

    .bu-messages::-webkit-scrollbar-thumb {
      background: #cbd5e1;
      border-radius: 3px;
    }

    .bu-msg {
      display: flex;
      flex-direction: column;
      max-width: 86%;
      animation: bu-fade-in 0.25s ease forwards;
    }

    @keyframes bu-fade-in {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .bu-msg-user {
      align-self: flex-end;
    }

    .bu-msg-assistant {
      align-self: flex-start;
    }

    .bu-bubble {
      padding: 10px 14px;
      border-radius: 14px;
      font-size: 13.5px;
      line-height: 1.5;
      word-break: break-word;
    }

    .bu-msg-user .bu-bubble {
      background: ${CONFIG.themeColor};
      color: #ffffff;
      border-bottom-right-radius: 3px;
    }

    .bu-msg-assistant .bu-bubble {
      background: #ffffff;
      color: #1e293b;
      border: 1px solid #e2e8f0;
      border-bottom-left-radius: 3px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .bu-time {
      font-size: 10.5px;
      color: #94a3b8;
      margin-top: 3px;
      padding: 0 4px;
    }

    .bu-msg-user .bu-time {
      text-align: right;
    }

    /* Markdown Formatted Elements */
    .bu-bubble strong {
      font-weight: 600;
      color: inherit;
    }

    .bu-code {
      background: rgba(0, 0, 0, 0.06);
      padding: 2px 5px;
      border-radius: 4px;
      font-family: monospace;
      font-size: 12px;
    }

    .bu-msg-user .bu-code {
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
    }

    .bu-link {
      color: #0284c7;
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    .bu-msg-user .bu-link {
      color: #e0f2fe;
    }

    .bu-list {
      margin: 4px 0 4px 18px;
    }

    .bu-list li {
      margin-bottom: 3px;
    }

    .bu-num-item {
      margin: 3px 0;
    }

    .bu-num-bullet {
      font-weight: 600;
    }

    .bu-paragraph {
      margin-bottom: 4px;
    }

    .bu-paragraph:last-child {
      margin-bottom: 0;
    }

    .bu-spacing {
      height: 6px;
    }

    /* Suggestion Chips */
    .bu-chips-container {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }

    .bu-chip {
      background: #ffffff;
      color: ${CONFIG.themeColor};
      border: 1px solid #cbd5e1;
      padding: 6px 11px;
      border-radius: 16px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
      box-shadow: 0 1px 2px rgba(0,0,0,0.03);
    }

    .bu-chip:hover {
      background: #f1f5f9;
      border-color: ${CONFIG.themeColor};
      transform: translateY(-1px);
    }

    .bu-chip:active {
      transform: translateY(0);
    }

    /* Typing Indicator */
    .bu-typing {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 10px 14px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      width: fit-content;
      margin-top: 4px;
    }

    .bu-typing-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #94a3b8;
      animation: bu-blink 1.4s infinite both;
    }

    .bu-typing-dot:nth-child(2) { animation-delay: 0.2s; }
    .bu-typing-dot:nth-child(3) { animation-delay: 0.4s; }

    @keyframes bu-blink {
      0%, 80%, 100% { opacity: 0.3; transform: scale(0.8); }
      40% { opacity: 1; transform: scale(1.1); }
    }

    /* Input Footer */
    .bu-footer {
      padding: 12px;
      background: #ffffff;
      border-top: 1px solid #e2e8f0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .bu-input-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .bu-input {
      flex: 1;
      height: 40px;
      padding: 8px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 20px;
      font-size: 13.5px;
      color: #1e293b;
      outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
    }

    .bu-input:focus {
      border-color: ${CONFIG.themeColor};
      box-shadow: 0 0 0 2px rgba(0, 51, 102, 0.12);
    }

    .bu-btn-send {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: ${CONFIG.themeColor};
      color: #ffffff;
      border: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s, transform 0.1s;
      outline: none;
      flex-shrink: 0;
    }

    .bu-btn-send:hover {
      background: #002244;
    }

    .bu-btn-send:disabled {
      background: #cbd5e1;
      cursor: not-allowed;
    }

    .bu-btn-send svg {
      width: 18px;
      height: 18px;
      fill: currentColor;
      margin-left: 2px;
    }

    .bu-disclaimer {
      font-size: 10.5px;
      color: #94a3b8;
      text-align: center;
      user-select: none;
    }

    /* Responsive Mobile Layout */
    @media (max-width: 640px) {
      .bu-launcher {
        width: 52px;
        height: 52px;
      }
      .bu-dismiss-btn {
        width: 26px;
        height: 26px;
        font-size: 15px;
      }
      .bu-header {
        cursor: default;
        padding-top: calc(14px + env(safe-area-inset-top, 0px));
      }
      .bu-btn-icon {
        width: 36px;
        height: 36px;
      }
      .bu-footer {
        padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      }
      .bu-input {
        font-size: 16px;
        height: 42px;
      }
      .bu-chat-window {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        width: 100vw;
        max-width: 100vw;
        height: 100vh;
        height: 100dvh;
        max-height: 100dvh;
        border-radius: 0;
        border: none;
        z-index: 2147483647;
      }
      .bu-tooltip {
        display: none !important;
      }
    }
  `;

  // Icons SVG
  const ICONS = {
    chat: `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>`,
    close: `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" title="ล้างการสนทนา"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>`,
    minimize: `<svg viewBox="0 0 24 24"><path d="M19 13H5v-2h14v2z"/></svg>`,
    send: `<svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>`
  };

  // Create Host Element & Attach Shadow Root
  const host = document.createElement('div');
  host.id = 'bu-chat-widget-root';
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  // Inject Stylesheet
  const styleEl = document.createElement('style');
  styleEl.textContent = STYLES;
  shadow.appendChild(styleEl);

  // Wrapper Container
  const wrapper = document.createElement('div');
  wrapper.className = 'bu-widget-wrapper';
  wrapper.innerHTML = `
    <!-- Floating Launcher -->
    <div class="bu-tooltip">${CONFIG.tooltip}</div>
    <div class="bu-launcher-wrap">
      <button class="bu-launcher" aria-label="Open Chat">
        <span class="bu-icon-open">${ICONS.chat}</span>
        <span class="bu-icon-close">${ICONS.close}</span>
      </button>
      <button class="bu-dismiss-btn" title="ปิดตัวช่วยแชท" aria-label="Hide Chat Widget">&times;</button>
    </div>

    <!-- Chat Window -->
    <div class="bu-chat-window">
      <!-- Header -->
      <div class="bu-header">
        <div class="bu-header-left">
          <div class="bu-avatar">${CONFIG.title.slice(0, 2).toUpperCase()}</div>
          <div class="bu-title-group">
            <span class="bu-title">${CONFIG.title}</span>
            <span class="bu-subtitle"><span class="bu-online-badge"></span> ${CONFIG.subtitle}</span>
          </div>
        </div>
        <div class="bu-header-actions">
          <button class="bu-btn-icon bu-btn-clear" title="ล้างการสนทนา">${ICONS.refresh}</button>
          <button class="bu-btn-icon bu-btn-minimize" title="ย่อหน้าต่าง">${ICONS.minimize}</button>
        </div>
      </div>

      <!-- Messages Body -->
      <div class="bu-messages"></div>

      <!-- Footer -->
      <div class="bu-footer">
        <div class="bu-input-row">
          <input type="text" class="bu-input" placeholder="พิมพ์ข้อความคำถาม..." />
          <button class="bu-btn-send" aria-label="Send Message">${ICONS.send}</button>
        </div>
        <div class="bu-disclaimer">${CONFIG.disclaimer}</div>
      </div>
    </div>
  `;
  shadow.appendChild(wrapper);

  // Element Selectors
  const launcher = wrapper.querySelector('.bu-launcher');
  const iconOpenEl = wrapper.querySelector('.bu-icon-open');
  const avatarEl = wrapper.querySelector('.bu-avatar');

  function applyCustomImage(container, url, alt) {
    if (!url || typeof url !== 'string') return;
    const trimmed = url.trim();
    if (!/^(https?:\/\/|\/|data:image\/)/i.test(trimmed)) return;
    const img = document.createElement('img');
    img.src = trimmed;
    img.alt = alt;
    container.textContent = '';
    container.appendChild(img);
  }

  applyCustomImage(iconOpenEl, CONFIG.launcherImage, CONFIG.title);
  applyCustomImage(avatarEl, CONFIG.avatarImage, CONFIG.title);

  const messagesContainer = wrapper.querySelector('.bu-messages');
  const inputEl = wrapper.querySelector('.bu-input');
  const sendBtn = wrapper.querySelector('.bu-btn-send');
  const clearBtn = wrapper.querySelector('.bu-btn-clear');
  const minimizeBtn = wrapper.querySelector('.bu-btn-minimize');
  const dismissBtn = wrapper.querySelector('.bu-dismiss-btn');
  const headerEl = wrapper.querySelector('.bu-header');
  const chatWindowEl = wrapper.querySelector('.bu-chat-window');

  const POS_STORAGE_KEY = 'bu_chat_widget_pos';
  const HIDDEN_STORAGE_KEY = 'bu_chat_widget_hidden';
  let wasDragged = false;

  const isMobileViewport = () => window.matchMedia('(max-width: 640px)').matches;

  function syncMobileViewportHeight() {
    if (isChatOpen && isMobileViewport() && window.visualViewport) {
      chatWindowEl.style.height = window.visualViewport.height + 'px';
      chatWindowEl.style.top = window.visualViewport.offsetTop + 'px';
      scrollToBottom();
    } else {
      chatWindowEl.style.height = '';
      if (isMobileViewport()) {
        chatWindowEl.style.top = '';
      }
    }
  }

  function updateChatWindowAnchor() {
    if (isMobileViewport()) {
      chatWindowEl.style.top = '';
      chatWindowEl.style.bottom = '';
      chatWindowEl.style.left = '';
      chatWindowEl.style.right = '';
      chatWindowEl.style.transformOrigin = '';
      return;
    }
    const rect = host.getBoundingClientRect();
    const openDownward = rect.top < window.innerHeight / 2;
    const openRightward = rect.left < window.innerWidth / 2;
    chatWindowEl.style.top = openDownward ? '76px' : 'auto';
    chatWindowEl.style.bottom = openDownward ? 'auto' : '76px';
    chatWindowEl.style.left = openRightward ? '0' : 'auto';
    chatWindowEl.style.right = openRightward ? 'auto' : '0';
    chatWindowEl.style.transformOrigin = `${openDownward ? 'top' : 'bottom'} ${openRightward ? 'left' : 'right'}`;
  }

  function applyPosition(left, top) {
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - 68);
    const maxTop = Math.max(margin, window.innerHeight - 68);
    const clampedLeft = Math.min(Math.max(margin, left), maxLeft);
    const clampedTop = Math.min(Math.max(margin, top), maxTop);
    host.style.left = clampedLeft + 'px';
    host.style.top = clampedTop + 'px';
    host.style.right = 'auto';
    host.style.bottom = 'auto';
    updateChatWindowAnchor();
    return { left: clampedLeft, top: clampedTop };
  }

  function loadSavedPosition() {
    try {
      const raw = localStorage.getItem(POS_STORAGE_KEY);
      if (!raw) return;
      const pos = JSON.parse(raw);
      if (typeof pos.left === 'number' && typeof pos.top === 'number') {
        applyPosition(pos.left, pos.top);
      }
    } catch (e) {}
  }

  function makeDraggable(handleEl, ignoreSelector, disableOnMobile) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    function onStart(e) {
      if (disableOnMobile && isMobileViewport()) return;
      if (ignoreSelector && e.target.closest(ignoreSelector)) return;
      if (e.button !== undefined && e.button !== 0) return;
      const point = e.touches ? e.touches[0] : e;
      const rect = host.getBoundingClientRect();
      dragging = true;
      wasDragged = false;
      startX = point.clientX;
      startY = point.clientY;
      origLeft = rect.left;
      origTop = rect.top;
    }

    function onMove(e) {
      if (!dragging) return;
      const point = e.touches ? e.touches[0] : e;
      const dx = point.clientX - startX;
      const dy = point.clientY - startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
        wasDragged = true;
      }
      if (wasDragged) {
        if (e.cancelable) e.preventDefault();
        applyPosition(origLeft + dx, origTop + dy);
      }
    }

    function onEnd() {
      if (!dragging) return;
      dragging = false;
      if (wasDragged) {
        const rect = host.getBoundingClientRect();
        try {
          localStorage.setItem(POS_STORAGE_KEY, JSON.stringify({ left: rect.left, top: rect.top }));
        } catch (err) {}
        setTimeout(() => { wasDragged = false; }, 50);
      }
    }

    handleEl.addEventListener('mousedown', onStart);
    handleEl.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchend', onEnd);
  }

  makeDraggable(launcher);
  makeDraggable(headerEl, 'button', true);
  loadSavedPosition();

  window.addEventListener('resize', () => {
    if (host.style.left && host.style.left !== 'auto') {
      const rect = host.getBoundingClientRect();
      applyPosition(rect.left, rect.top);
    } else {
      updateChatWindowAnchor();
    }
    syncMobileViewportHeight();
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncMobileViewportHeight);
    window.visualViewport.addEventListener('scroll', syncMobileViewportHeight);
  }

  function hideWidget() {
    toggleChat(false);
    host.style.display = 'none';
    try { sessionStorage.setItem(HIDDEN_STORAGE_KEY, '1'); } catch (e) {}
  }

  function showWidget() {
    host.style.display = '';
    try { sessionStorage.removeItem(HIDDEN_STORAGE_KEY); } catch (e) {}
    if (host.style.left && host.style.left !== 'auto') {
      const rect = host.getBoundingClientRect();
      applyPosition(rect.left, rect.top);
    }
  }

  function resetWidgetPosition() {
    try { localStorage.removeItem(POS_STORAGE_KEY); } catch (e) {}
    host.style.left = '';
    host.style.top = '';
    host.style.right = '';
    host.style.bottom = '';
    chatWindowEl.style.top = '';
    chatWindowEl.style.bottom = '';
    chatWindowEl.style.left = '';
    chatWindowEl.style.right = '';
    chatWindowEl.style.transformOrigin = '';
  }

  try {
    if (sessionStorage.getItem(HIDDEN_STORAGE_KEY) === '1') {
      host.style.display = 'none';
    }
  } catch (e) {}

  let isChatOpen = false;
  let isStreaming = false;
  let messageHistory = loadLocalHistory();

  function toggleChat(forceState) {
    isChatOpen = (typeof forceState === 'boolean') ? forceState : !isChatOpen;
    if (isChatOpen) {
      updateChatWindowAnchor();
      wrapper.classList.add('bu-open');
      syncMobileViewportHeight();
      setTimeout(() => inputEl.focus(), 250);
      scrollToBottom();
    } else {
      wrapper.classList.remove('bu-open');
      syncMobileViewportHeight();
    }
  }

  launcher.addEventListener('click', () => {
    if (wasDragged) return;
    toggleChat();
  });
  minimizeBtn.addEventListener('click', () => toggleChat(false));
  dismissBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hideWidget();
  });

  window.BUChatWidget = {
    show: showWidget,
    hide: hideWidget,
    open: () => { showWidget(); toggleChat(true); },
    close: () => toggleChat(false),
    toggle: () => { showWidget(); toggleChat(); },
    resetPosition: resetWidgetPosition
  };

  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  function formatTime(date) {
    const d = date ? new Date(date) : new Date();
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function appendMessageUI(role, content, timestamp) {
    const msgEl = document.createElement('div');
    msgEl.className = `bu-msg bu-msg-${role}`;
    msgEl.innerHTML = `
      <div class="bu-bubble">${renderMarkdown(content)}</div>
      <div class="bu-time">${formatTime(timestamp)}</div>
    `;
    messagesContainer.appendChild(msgEl);
    scrollToBottom();
    return msgEl;
  }

  function renderWelcomeAndChips() {
    messagesContainer.innerHTML = '';

    // Welcome Message
    appendMessageUI('assistant', CONFIG.welcomeMessage, new Date());

    // Render Suggestion Chips
    if (CONFIG.suggestionChips && CONFIG.suggestionChips.length > 0) {
      const chipsEl = document.createElement('div');
      chipsEl.className = 'bu-chips-container';
      CONFIG.suggestionChips.forEach(chipText => {
        const chip = document.createElement('button');
        chip.className = 'bu-chip';
        chip.textContent = chipText;
        chip.addEventListener('click', () => {
          if (!isStreaming) {
            handleSendMessage(chipText);
          }
        });
        chipsEl.appendChild(chip);
      });
      messagesContainer.appendChild(chipsEl);
      scrollToBottom();
    }
  }

  function renderHistory() {
    if (!messageHistory || messageHistory.length === 0) {
      renderWelcomeAndChips();
      return;
    }
    messagesContainer.innerHTML = '';
    messageHistory.forEach(m => {
      appendMessageUI(m.role, m.content, m.timestamp);
    });
    scrollToBottom();
  }

  // Clear Chat History
  clearBtn.addEventListener('click', async () => {
    if (isStreaming) return;
    if (confirm('คุณต้องการล้างประวัติการสนทนาทั้งหมดใช่หรือไม่?')) {
      messageHistory = [];
      saveLocalHistory([]);
      renderWelcomeAndChips();
      try {
        fetch(`${CONFIG.apiBase}/api/widget/clear`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId })
        }).catch(() => {});
      } catch (e) {}
    }
  });

  // Handle Send Message & SSE Streaming
  async function handleSendMessage(customText) {
    const text = (typeof customText === 'string') ? customText.trim() : inputEl.value.trim();
    if (!text || isStreaming) return;

    inputEl.value = '';
    isStreaming = true;
    sendBtn.disabled = true;

    // Append user message
    const userTimestamp = new Date();
    appendMessageUI('user', text, userTimestamp);
    messageHistory.push({ role: 'user', content: text, timestamp: userTimestamp });
    saveLocalHistory(messageHistory);

    // Typing indicator
    const typingEl = document.createElement('div');
    typingEl.className = 'bu-typing';
    typingEl.innerHTML = `
      <div class="bu-typing-dot"></div>
      <div class="bu-typing-dot"></div>
      <div class="bu-typing-dot"></div>
    `;
    messagesContainer.appendChild(typingEl);
    scrollToBottom();

    let assistantMsgEl = null;
    let assistantBubble = null;
    let fullResponseText = '';

    try {
      const response = await fetch(`${CONFIG.apiBase}/api/widget/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream'
        },
        body: JSON.stringify({
          sessionId,
          message: text,
          metadata: {
            pageUrl: window.location.href,
            pageTitle: document.title
          }
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP Error ${response.status}`);
      }

      if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);

      assistantMsgEl = document.createElement('div');
      assistantMsgEl.className = 'bu-msg bu-msg-assistant';
      assistantMsgEl.innerHTML = `
        <div class="bu-bubble"></div>
        <div class="bu-time">${formatTime(new Date())}</div>
      `;
      messagesContainer.appendChild(assistantMsgEl);
      assistantBubble = assistantMsgEl.querySelector('.bu-bubble');
      scrollToBottom();

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep uncompleted chunk

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;

          const jsonStr = trimmed.substring(5).trim();
          try {
            const data = JSON.parse(jsonStr);

            if (data.token) {
              fullResponseText += data.token;
              assistantBubble.innerHTML = renderMarkdown(fullResponseText);
              scrollToBottom();
            } else if (data.done) {
              if (data.fullText) fullResponseText = data.fullText;
              assistantBubble.innerHTML = renderMarkdown(fullResponseText);
            } else if (data.error) {
              fullResponseText += `\n[${data.error}]`;
              assistantBubble.innerHTML = renderMarkdown(fullResponseText);
            }
          } catch (jsonErr) {}
        }
      }

      // Save assistant message in history
      const assistantTimestamp = new Date();
      messageHistory.push({ role: 'assistant', content: fullResponseText, timestamp: assistantTimestamp });
      saveLocalHistory(messageHistory);

    } catch (err) {
      if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
      const errorMsg = 'ขออภัยครับ การเชื่อมต่อขัดข้อง กรุณาลองใหม่อีกครั้ง หรือดูข้อมูลเพิ่มเติมได้ที่ https://www.rast.or.th';
      appendMessageUI('assistant', errorMsg, new Date());
      messageHistory.push({ role: 'assistant', content: errorMsg, timestamp: new Date() });
      saveLocalHistory(messageHistory);
    } finally {
      isStreaming = false;
      sendBtn.disabled = false;
      scrollToBottom();
      inputEl.focus();
    }
  }

  // Keyboard Enter listener
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  });

  sendBtn.addEventListener('click', () => handleSendMessage());

  // Render initial history or welcome
  renderHistory();

})();
