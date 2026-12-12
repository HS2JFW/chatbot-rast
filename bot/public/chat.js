document.addEventListener('DOMContentLoaded', () => {
    const BASE_PATH = window.ADMIN_BASE_PATH !== undefined 
        ? window.ADMIN_BASE_PATH 
        : (window.location.pathname.startsWith('/manage') ? '/manage' : '');

    // Theme Toggler
    const themeToggleBtn = document.getElementById('theme-toggle');
    const htmlEl = document.documentElement;
    const themeIcon = themeToggleBtn.querySelector('i');

    function toggleTheme() {
        if (htmlEl.getAttribute('data-theme') === 'dark') {
            htmlEl.removeAttribute('data-theme');
            themeIcon.classList.replace('fa-sun', 'fa-moon');
            localStorage.setItem('theme', 'light');
        } else {
            htmlEl.setAttribute('data-theme', 'dark');
            themeIcon.classList.replace('fa-moon', 'fa-sun');
            localStorage.setItem('theme', 'dark');
        }
    }

    if (localStorage.getItem('theme') === 'light') {
        htmlEl.removeAttribute('data-theme');
        themeIcon.classList.replace('fa-sun', 'fa-moon');
    } else {
        themeIcon.classList.replace('fa-moon', 'fa-sun');
    }
    themeToggleBtn.addEventListener('click', toggleTheme);

    // Load dynamic system name
    fetch(BASE_PATH + '/api/info')
        .then(r => r.json())
        .then(data => {
            if (data.systemName) {
                document.title = 'Live Chat - ' + data.systemName;
                document.querySelectorAll('.brand-name').forEach(el => el.textContent = data.systemName);
                localStorage.setItem('system_name', data.systemName);
                const logo = document.querySelector('.sidebar-header .logo');
                if (logo) {
                    const isColl = document.body.classList.contains('sidebar-collapsed') ||
                                   document.documentElement.classList.contains('sidebar-collapsed');
                    logo.setAttribute('title', isColl ? 'คลิกเพื่อขยายเมนู' : data.systemName);
                }
            }
            const openwebuiLink = document.getElementById('openwebui-link');
            if (openwebuiLink) {
                const protocol = window.location.protocol || 'http:';
                const host = window.location.hostname || 'localhost';
                openwebuiLink.href = `${protocol}//${host}/`;
            }
        })
        .catch(() => {});

    /* =========================================
       Chat Logs & Live Chat Logic
       ========================================= */
    const chatUserList = document.getElementById('chat-user-list');
    const chatMessages = document.getElementById('chat-messages');
    const chatCurrentUser = document.getElementById('chat-current-user');
    const chatMessageCount = document.getElementById('chat-message-count');
    const chatSearchInput = document.getElementById('chat-search-input');
    const chatInputArea = document.getElementById('chat-input-area');
    const chatReplyInput = document.getElementById('chat-reply-input');
    const btnSendReply = document.getElementById('btn-send-reply');
    
    let allChatUsers = [];
    let currentActiveUserId = null;
    let currentHistory = [];

    async function loadChatUsers() {
        if (!chatUserList) return; // safety
        chatUserList.innerHTML = '<div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading...</div>';
        try {
            const response = await fetch(BASE_PATH + '/api/chatlogs');
            const data = await response.json();
            if (response.ok) {
                allChatUsers = data;
                renderChatUsers(allChatUsers);
                if (currentActiveUserId === null && allChatUsers.length > 0) {
                    loadUserChat(allChatUsers[0].userId);
                }
            } else {
                chatUserList.innerHTML = `<div class="chat-empty-state"><i class="fa-solid fa-triangle-exclamation"></i><p>Error: ${data.error}</p></div>`;
            }
        } catch (error) {
            chatUserList.innerHTML = `<div class="chat-empty-state"><i class="fa-solid fa-triangle-exclamation"></i><p>Failed to load</p></div>`;
        }
    }

    function getPlatformIcon(platform) {
        if (platform === 'Telegram') {
            return '<i class="fa-brands fa-telegram" style="color: #229ED9;" title="Telegram"></i>';
        }
        if (platform === 'OpenWebUI') {
            return '<i class="fa-solid fa-globe" style="color: #3b82f6;" title="Open WebUI"></i>';
        }
        if (platform === 'Widget' || platform === 'WEB_WIDGET' || platform === 'web') {
            return '<i class="fa-solid fa-comments" style="color: #8b5cf6;" title="Widget"></i>';
        }
        return '<i class="fa-brands fa-line" style="color: #00C300;" title="LINE"></i>';
    }

    function renderChatUsers(users) {
        chatUserList.innerHTML = '';
        if (users.length === 0) {
            chatUserList.innerHTML = '<div class="chat-empty-state"><p>No active users</p></div>';
            return;
        }

        users.sort((a, b) => {
            if (a.mode === 'human' && b.mode !== 'human') return -1;
            if (a.mode !== 'human' && b.mode === 'human') return 1;
            return b.lastAccess - a.lastAccess;
        });

        users.forEach(user => {
            const div = document.createElement('div');
            div.className = `chat-user-item ${user.userId === currentActiveUserId ? 'active' : ''}`;
            div.onclick = () => loadUserChat(user.userId);
            
            const timeString = new Date(user.lastAccess).toLocaleString();
            const platformIcon = getPlatformIcon(user.platform);
            const liveBadge = user.mode === 'human' ? '<span style="color: #ef4444; font-size: 10px; margin-left: 8px; vertical-align: middle;"><i class="fa-solid fa-circle"></i> Live</span>' : '';
            const displayName = platformIcon + ' ' + (user.userName || user.userId) + liveBadge;
            const profileImg = user.pictureUrl ? `<img src="${user.pictureUrl}" class="chat-user-avatar" alt="Profile">` : `<div class="chat-user-avatar-placeholder"><i class="fa-solid fa-user"></i></div>`;
            
            div.innerHTML = `
                ${profileImg}
                <div class="chat-user-info">
                    <div class="chat-user-id" title="${user.userId}">${displayName}</div>
                    <div class="chat-user-meta">
                        <span><i class="fa-solid fa-message"></i> ${user.messageCount}</span>
                        <span>${timeString}</span>
                    </div>
                </div>
            `;
            chatUserList.appendChild(div);
        });
    }

    async function loadUserChat(userId) {
        currentActiveUserId = userId;
        renderChatUsers(allChatUsers);

        const userObj = allChatUsers.find(u => u.userId === userId) || { userId };
        const displayName = userObj.userName || userId;

        const platformIcon = getPlatformIcon(userObj.platform);

        chatMessages.innerHTML = '<div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading messages...</div>';
        chatCurrentUser.innerHTML = `${platformIcon} ${displayName}`;
        chatMessageCount.textContent = '...';
        chatInputArea.style.display = 'none';

        try {
            const response = await fetch(`${BASE_PATH}/api/chatlogs/${userId}`);
            const data = await response.json();
            
            if (response.ok) {
                currentHistory = data.history;
                chatMessageCount.textContent = `${currentHistory.length} messages`;
                
                // Show message search input and apply existing filter if any
                const messageSearchInput = document.getElementById('message-search-input');
                const chatMessageSearchContainer = document.getElementById('chat-message-search-container');
                if (chatMessageSearchContainer) chatMessageSearchContainer.style.display = 'block';
                
                if (messageSearchInput && messageSearchInput.value) {
                    const term = messageSearchInput.value.toLowerCase();
                    const filtered = currentHistory.filter(msg => msg.content && msg.content.toLowerCase().includes(term));
                    renderChatMessages(filtered);
                } else {
                    renderChatMessages(currentHistory);
                }
                
                const endChatBtn = document.getElementById('btn-end-chat');
                if (data.mode === 'human') {
                    endChatBtn.style.display = 'inline-block';
                    chatInputArea.style.display = 'flex';
                } else {
                    endChatBtn.style.display = 'none';
                    chatInputArea.style.display = 'none';
                }
            } else {
                chatMessages.innerHTML = `<div class="chat-empty-state"><i class="fa-solid fa-triangle-exclamation"></i><p>Error: ${data.error}</p></div>`;
            }
        } catch (error) {
            chatMessages.innerHTML = `<div class="chat-empty-state"><i class="fa-solid fa-triangle-exclamation"></i><p>Failed to load</p></div>`;
        }
    }

    function renderChatMessages(history) {
        chatMessages.innerHTML = '';
        if (!history || history.length === 0) {
            chatMessages.innerHTML = '<div class="chat-empty-state"><i class="fa-regular fa-comments"></i><p>No messages</p></div>';
            return;
        }

        history.forEach(msg => {
            const wrapper = document.createElement('div');
            wrapper.className = `chat-bubble-wrapper ${msg.role === 'user' ? 'user' : 'assistant'}`;
            
            const timeString = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString() : '';
            const formattedContent = msg.content.replace(/\n/g, '<br>');
            
            let attachmentHtml = '';
            if (msg.attachment) {
                if (msg.contentType && msg.contentType.startsWith('image/')) {
                    attachmentHtml = `<div class="chat-attachment"><img src="${msg.attachment}" alt="Image Attachment" style="max-width: 100%; border-radius: 8px; margin-top: 8px;"></div>`;
                } else {
                    attachmentHtml = `<div class="chat-attachment"><a href="${msg.attachment}" target="_blank" class="btn btn-outline" style="display: inline-block; margin-top: 8px; font-size: 12px; text-decoration: none;"><i class="fa-solid fa-file"></i> Download File</a></div>`;
                }
            }
            
            wrapper.innerHTML = `
                <div class="chat-bubble">
                    ${formattedContent}
                    ${attachmentHtml}
                </div>
                <div class="chat-timestamp">${timeString}</div>
            `;
            chatMessages.appendChild(wrapper);
        });

        setTimeout(() => {
            chatMessages.scrollTop = chatMessages.scrollHeight;
        }, 10);
    }

    if (chatSearchInput) {
        chatSearchInput.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            const filtered = allChatUsers.filter(u => u.userId.toLowerCase().includes(term) || (u.userName && u.userName.toLowerCase().includes(term)));
            renderChatUsers(filtered);
        });
    }

    const messageSearchInput = document.getElementById('message-search-input');
    if (messageSearchInput) {
        messageSearchInput.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            if (!term) {
                renderChatMessages(currentHistory);
            } else {
                const filtered = currentHistory.filter(msg => msg.content && msg.content.toLowerCase().includes(term));
                renderChatMessages(filtered);
            }
        });
    }

    // Auto-refresh chat every 5 seconds on this dedicated page
    setInterval(() => {
        loadChatUsers();
        if (currentActiveUserId) {
            fetch(`${BASE_PATH}/api/chatlogs/${currentActiveUserId}`)
                .then(res => res.json())
                .then(data => {
                    currentHistory = data.history;
                    chatMessageCount.textContent = `${currentHistory.length} messages`;
                    
                    if (messageSearchInput && messageSearchInput.value) {
                        const term = messageSearchInput.value.toLowerCase();
                        const filtered = currentHistory.filter(msg => msg.content && msg.content.toLowerCase().includes(term));
                        renderChatMessages(filtered);
                    } else {
                        renderChatMessages(currentHistory);
                    }
                });
        }
    }, 5000);

    // Initial Load
    loadChatUsers();

    // Send Reply
    async function sendReply() {
        const text = chatReplyInput.value.trim();
        if (!text || !currentActiveUserId) return;
        
        chatReplyInput.value = '';
        btnSendReply.disabled = true;

        try {
            const res = await fetch(`${BASE_PATH}/api/chatlogs/${currentActiveUserId}/reply`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text })
            });
            if (res.ok) {
                loadUserChat(currentActiveUserId);
            }
        } catch (e) {
            console.error(e);
        } finally {
            btnSendReply.disabled = false;
        }
    }

    if (btnSendReply) {
        btnSendReply.addEventListener('click', sendReply);
        chatReplyInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') sendReply();
        });
    }

    // Attach File
    const btnAttachFile = document.getElementById('btn-attach-file');
    const chatFileInput = document.getElementById('chat-file-input');
    
    if (btnAttachFile && chatFileInput) {
        btnAttachFile.addEventListener('click', () => {
            chatFileInput.click();
        });

        chatFileInput.addEventListener('change', async (e) => {
            if (!currentActiveUserId || !e.target.files || e.target.files.length === 0) return;
            const file = e.target.files[0];
            const formData = new FormData();
            formData.append('file', file);
            
            btnAttachFile.disabled = true;
            btnAttachFile.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>';

            try {
                const res = await fetch(`${BASE_PATH}/api/chatlogs/${currentActiveUserId}/upload`, {
                    method: 'POST',
                    body: formData
                });
                if (res.ok) {
                    loadUserChat(currentActiveUserId);
                } else {
                    alert('Upload failed');
                }
            } catch (err) {
                console.error("Upload error:", err);
                alert('Upload error');
            } finally {
                btnAttachFile.disabled = false;
                btnAttachFile.innerHTML = '<i class="fa-solid fa-paperclip"></i>';
                chatFileInput.value = ''; // Reset input
            }
        });
    }

    // End Chat
    const endChatBtn = document.getElementById('btn-end-chat');
    if (endChatBtn) {
        endChatBtn.addEventListener('click', async () => {
            if (!currentActiveUserId) return;
            if (!confirm("Are you sure you want to end this live chat and return the user to the bot?")) return;
            
            try {
                const res = await fetch(`${BASE_PATH}/api/chatlogs/${currentActiveUserId}/resolve`, {
                    method: 'POST'
                });
                if (res.ok) {
                    loadChatUsers();
                    loadUserChat(currentActiveUserId);
                }
            } catch (e) {
                console.error(e);
            }
        });
    }
});
