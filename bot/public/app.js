document.addEventListener('DOMContentLoaded', () => {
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

    // Load saved theme
    if (localStorage.getItem('theme') === 'light') {
        htmlEl.removeAttribute('data-theme');
        themeIcon.classList.replace('fa-sun', 'fa-moon');
    } else {
        themeIcon.classList.replace('fa-moon', 'fa-sun');
    }

    themeToggleBtn.addEventListener('click', toggleTheme);

    // Tab Navigation
    const navItems = document.querySelectorAll('.nav-item');
    const tabPanes = document.querySelectorAll('.tab-pane');
    const pageTitle = document.getElementById('page-title');

    function activateTab(targetId) {
        if (!targetId) return;
        const matchingNavItem = Array.from(navItems).find(nav => nav.getAttribute('data-target') === targetId);

        navItems.forEach(nav => {
            if (nav.getAttribute('data-target')) {
                nav.classList.remove('active');
            }
        });

        if (matchingNavItem) {
            matchingNavItem.classList.add('active');
            const spanText = matchingNavItem.querySelector('span');
            if (pageTitle && spanText) {
                pageTitle.textContent = spanText.textContent;
            }
        }

        tabPanes.forEach(pane => {
            if (pane.id === targetId) {
                pane.classList.add('active');
            } else {
                pane.classList.remove('active');
            }
        });
    }

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            const targetId = item.getAttribute('data-target');
            if (!targetId) return; // Allow standard links (e.g. /chat, /audit, Open WebUI)
            e.preventDefault();
            activateTab(targetId);
            const basePath = window.ADMIN_BASE_PATH !== undefined 
                ? window.ADMIN_BASE_PATH 
                : (window.location.pathname.startsWith('/manage') ? '/manage' : '');
            const newUrl = targetId === 'km-tab' ? (basePath ? `${basePath}/?tab=km` : '/?tab=km') : (basePath ? `${basePath}/` : '/');
            window.history.replaceState(null, '', newUrl);
        });
    });

    // Check query params or hash on initial page load
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('tab') === 'km' || window.location.hash === '#km' || window.location.hash === '#km-tab') {
        activateTab('km-tab');
    }

    // Clean up any stale fallback/dummy token left from previous builds
    try {
        const staleToken = localStorage.getItem('LIGHTRAG-API-TOKEN');
        if (staleToken && (staleToken.includes('fallback') || staleToken.includes('admin'))) {
            localStorage.removeItem('LIGHTRAG-API-TOKEN');
            localStorage.removeItem('LIGHTRAG-LAST-TOKEN-RENEWAL');
            localStorage.removeItem('LIGHTRAG-PREVIOUS-USER');
        }
    } catch (e) {}

    // Dynamic KM iframe and Open WebUI link
    const BASE_PATH = window.ADMIN_BASE_PATH !== undefined 
        ? window.ADMIN_BASE_PATH 
        : (window.location.pathname.startsWith('/manage') ? '/manage' : '');
    const kmIframe = document.getElementById('km-iframe');
    const kmExternalLink = document.getElementById('km-external-link');
    const openwebuiLink = document.getElementById('openwebui-link');
    const host = window.location.hostname || 'localhost';

    if (kmIframe) {
        const targetSrc = (BASE_PATH || '') + '/km/webui/';
        if (kmIframe.getAttribute('src') !== targetSrc) {
            kmIframe.src = targetSrc;
        }
        if (kmExternalLink) kmExternalLink.href = targetSrc;
    }

    if (openwebuiLink) {
        const protocol = window.location.protocol || 'http:';
        openwebuiLink.href = `${protocol}//${host}/`;
    }

    // Configuration Manager
    const configContainer = document.getElementById('config-fields-container');
    const configForm = document.getElementById('config-form');
    const btnRefresh = document.getElementById('btn-refresh');
    const btnSave = document.getElementById('btn-save');
    const toast = document.getElementById('toast');
    let currentConfigData = {};

    function showToast(message, isError = false) {
        const icon = toast.querySelector('i');
        const msg = toast.querySelector('.toast-message');
        msg.textContent = message;
        
        if (isError) {
            toast.style.borderLeftColor = '#ef4444';
            icon.className = 'fa-solid fa-circle-exclamation toast-icon';
            icon.style.color = '#ef4444';
        } else {
            toast.style.borderLeftColor = 'var(--success)';
            icon.className = 'fa-solid fa-circle-check toast-icon';
            icon.style.color = 'var(--success)';
        }

        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
    }

    async function loadConfig() {
        configContainer.innerHTML = '<div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading configuration...</div>';
        try {
            const response = await fetch(BASE_PATH + '/api/config');
            if (!response.ok) throw new Error('Failed to fetch config');
            currentConfigData = await response.json();
            
            renderConfigFields(currentConfigData);
        } catch (error) {
            configContainer.innerHTML = `<div style="color: #ef4444; grid-column: 1/-1;">Error loading config: ${error.message}</div>`;
        }
    }

    const fieldMeta = {
        'SYSTEM_NAME': {
            label: 'ชื่อระบบ (System Identity)',
            desc: 'ชื่อที่แสดงใน Dashboard, Live Chat, และหัวข้อ Open Web UI'
        },
        'ENABLE_LIVE_SUPPORT': {
            label: 'เปิดใช้งาน Live Support (Live Chat)',
            desc: 'เปิดหรือปิดเมนูและการเข้าถึงหน้าสนทนาสด Live Support ในระบบ'
        },
        'BOT_PLATFORM': {
            label: 'แพลตฟอร์มการทำงาน (Bot Platform)',
            desc: 'เลือกเปิดใช้งานเฉพาะ LINE, Telegram หรือทั้งสองระบบ'
        },
        'LINE_CHANNEL_ACCESS_TOKEN': {
            label: 'LINE Channel Access Token',
            desc: 'Long-lived Token จาก LINE Developers Console'
        },
        'LINE_CHANNEL_SECRET': {
            label: 'LINE Channel Secret',
            desc: 'Secret Key สำหรับตรวจสอบ Webhook Signature ของ LINE'
        },
        'TELEGRAM_BOT_TOKEN': {
            label: 'Telegram Bot Token',
            desc: 'API Token ที่ได้จาก @BotFather ใน Telegram'
        },
        'CHATBOT_LLM_BASE_URL': {
            label: 'Chatbot LLM Base URL',
            desc: 'URL ของ AI Gateway หรือ OpenAI-compatible endpoint'
        },
        'CHATBOT_LLM_API_KEY': {
            label: 'Chatbot LLM API Key',
            desc: 'API Key สำหรับเชื่อมต่อ LLM ตอบแชท'
        },
        'CHATBOT_MODEL_NAME': {
            label: 'Chatbot Model Name',
            desc: 'โมเดลหลักที่ใช้ในการสนทนากับผู้ใช้งาน (เช่น gpt-4o-mini)'
        },
        'LIGHTRAG_LLM_BINDING': {
            label: 'LightRAG LLM Binding',
            desc: 'ประเภท Binding สำหรับ LLM เช่น openai'
        },
        'LIGHTRAG_LLM_BASE_URL': {
            label: 'LightRAG LLM Base URL',
            desc: 'URL เชื่อมต่อโมเดลสำหรับ LightRAG Graph Extraction'
        },
        'LIGHTRAG_LLM_API_KEY': {
            label: 'LightRAG LLM API Key',
            desc: 'API Key สำหรับ LightRAG LLM'
        },
        'LIGHTRAG_LLM_MODEL': {
            label: 'LightRAG LLM Model',
            desc: 'โมเดลที่ใช้แยก Entity & Relationship ใน Knowledge Graph'
        },
        'LIGHTRAG_EMBEDDING_BINDING': {
            label: 'LightRAG Embedding Binding',
            desc: 'ประเภท Embedding Binding เช่น openai'
        },
        'LIGHTRAG_EMBEDDING_MODEL': {
            label: 'LightRAG Embedding Model',
            desc: 'โมเดล Vector Embedding (เช่น bu-nai/qwen3-embedding-4b)'
        },
        'LIGHTRAG_EMBEDDING_DIM': {
            label: 'Embedding Dimension',
            desc: 'ขนาด Dimension ของ Vector Embedding (เช่น 2560 สำหรับ Qwen3)'
        },
        'LIGHTRAG_SUMMARY_LANGUAGE': {
            label: 'Summary Language',
            desc: 'ภาษาที่ใช้ในการสรุปเนื้อหา เช่น Thai หรือ English'
        },
        'LIGHTRAG_QUERY_MODE': {
            label: 'LightRAG Query Mode',
            desc: 'โหมดการค้นหา: local, global, hybrid หรือ naive'
        },
        'LIGHTRAG_RESPONSE_TYPE': {
            label: 'Response Type',
            desc: 'รูปแบบการตอบกลับ เช่น Multiple Paragraphs หรือ Bullet Points'
        },
        'LIGHTRAG_WORKSPACE': {
            label: 'LightRAG Workspace',
            desc: 'ชื่อโฟลเดอร์สำหรับเก็บ Graph และ Status'
        },
        'LIGHTRAG_API_URL': {
            label: 'LightRAG API URL',
            desc: 'Endpoint ภายในสำหรับติดต่อ LightRAG Service'
        },
        'DOMAIN_NAME': {
            label: 'SSL Domain Name',
            desc: 'ชื่อโดเมนหลักสำหรับออกใบรับรอง SSL อัตโนมัติ (เช่น jdev.bu.ac.th)'
        },
        'ADMIN_PORT': {
            label: 'Admin SSL Port',
            desc: 'พอร์ต HTTPS สำหรับเข้าหน้า Configuration Manager (ค่าเริ่มต้น 8443)'
        },
        'PORT': {
            label: 'Internal Bot Port',
            desc: 'พอร์ตภายในของ Bot Server (ค่าเริ่มต้น 3000)'
        },
        'BYPASS_AGENT_LLM': {
            label: 'Bypass Agent LLM',
            desc: 'ข้าม LLM ตัวที่สองหาก LightRAG ได้คำตอบแล้ว เพื่อเพิ่มความเร็ว'
        },
        'KEYCLOAK_BASE_URL': {
            label: 'Keycloak Base URL',
            desc: 'URL ของเซิร์ฟเวอร์ Keycloak SSO มหาวิทยาลัย (เช่น http://oauth.bu.ac.th)'
        },
        'KEYCLOAK_REALM': {
            label: 'Keycloak Realm',
            desc: 'ชื่อ Realm ใน Keycloak ที่เชื่อมต่อ (เช่น bu)'
        },
        'KEYCLOAK_CLIENT_ID': {
            label: 'Keycloak Client ID',
            desc: 'Client ID สำหรับระบบนี้ใน Keycloak Console'
        },
        'KEYCLOAK_CLIENT_SECRET': {
            label: 'Keycloak Client Secret',
            desc: 'Secret Key ของ Client ใน Keycloak'
        },
        'ADMIN_EMAILS': {
            label: 'Admin Email Whitelist',
            desc: 'รายชื่ออีเมลผู้มีสิทธิ์ดูแลระบบ (คั่นด้วยเครื่องหมายจุลภาค ,)'
        },
        'LOCAL_ADMIN_PASSWORD': {
            label: 'Local Admin Password',
            desc: 'รหัสผ่านสำรองสำหรับล็อกอินฉุกเฉินกรณี SSO ไม่พร้อมใช้งาน'
        },
        'SESSION_SECRET': {
            label: 'Session Secret',
            desc: 'คีย์สุ่มสำหรับเข้ารหัส Session Cookie ของผู้ดูแลระบบ'
        },
        'MONGODB_URI': {
            label: 'MongoDB Connection URI',
            desc: 'URI เชื่อมต่อฐานข้อมูล MongoDB สำหรับเก็บประวัติแชท'
        },
        'MONGODB_USERNAME': {
            label: 'MongoDB Username',
            desc: 'ชื่อผู้ใช้สำหรับเข้าถึง MongoDB'
        },
        'MONGODB_PASSWORD': {
            label: 'MongoDB Password',
            desc: 'รหัสผ่านสำหรับเข้าถึง MongoDB'
        },
        'LIGHTRAG_NEO4J_URI': {
            label: 'Neo4j Connection URI',
            desc: 'URI เชื่อมต่อฐานข้อมูลกราฟ Neo4j (เช่น bolt://neo4j:7687)'
        },
        'LIGHTRAG_NEO4J_USERNAME': {
            label: 'Neo4j Username',
            desc: 'ชื่อผู้ใช้สำหรับเข้าถึง Neo4j'
        },
        'LIGHTRAG_NEO4J_PASSWORD': {
            label: 'Neo4j Password',
            desc: 'รหัสผ่านสำหรับเข้าถึง Neo4j'
        },
        'LIGHTRAG_QDRANT_URL': {
            label: 'Qdrant Vector DB URL',
            desc: 'URL เชื่อมต่อ Qdrant Vector Database (เช่น http://qdrant:6333)'
        }
    };

    // Keys that should render as a <select> dropdown instead of text input
    const selectOptions = {
        'ENABLE_LIVE_SUPPORT': [
            { value: 'true', label: '✅ เปิดใช้งาน (Enabled)' },
            { value: 'false', label: '❌ ปิดใช้งาน (Disabled)' }
        ],
        'BOT_PLATFORM': [
            { value: 'line', label: '📱 LINE Only' },
            { value: 'telegram', label: '💬 Telegram Only' },
            { value: 'both', label: '🔗 Both (LINE + Telegram)' }
        ],
        'LIGHTRAG_QUERY_MODE': [
            { value: 'hybrid', label: 'Hybrid (ผสมผสาน Graph + Vector - แนะนำสูงสุด)' },
            { value: 'local', label: 'Local (ค้นหาเน้น Entities เจาะจง)' },
            { value: 'global', label: 'Global (สรุปภาพรวมกว้าง)' },
            { value: 'naive', label: 'Naive (Vector Search ธรรมดา)' }
        ],
        'BYPASS_AGENT_LLM': [
            { value: 'false', label: 'false (ส่งต่อให้ Chatbot LLM ปรับสำนวน)' },
            { value: 'true', label: 'true (ตอบด้วยผลลัพธ์ LightRAG ทันที - เร็วสุด)' }
        ],
        'LIGHTRAG_RESPONSE_TYPE': [
            { value: 'Multiple Paragraphs', label: 'Multiple Paragraphs (ย่อหน้าอธิบาย)' },
            { value: 'Bullet Points', label: 'Bullet Points (ข้อความกระชับเป็นข้อๆ)' }
        ],
        'LIGHTRAG_LLM_BINDING': [
            { value: 'openai', label: 'openai (OpenAI-compatible / AI Gateway)' },
            { value: 'ollama', label: 'ollama (Ollama Local Model)' }
        ],
        'LIGHTRAG_EMBEDDING_BINDING': [
            { value: 'openai', label: 'openai (OpenAI-compatible / AI Gateway)' },
            { value: 'ollama', label: 'ollama (Ollama Local Model)' }
        ]
    };

    // Keys whose config groups should be shown/hidden based on BOT_PLATFORM value
    const platformVisibility = {
        'line': ['📱 บัญชี LINE OA (LINE Official Account)'],
        'telegram': ['💬 บัญชี Telegram (Telegram Bot)'],
        'both': ['📱 บัญชี LINE OA (LINE Official Account)', '💬 บัญชี Telegram (Telegram Bot)']
    };

    function updateBrandTitle(systemName) {
        if (!systemName) return;
        localStorage.setItem('system_name', systemName);
        document.title = `${systemName} - Admin Dashboard`;
        document.querySelectorAll('.brand-name').forEach(el => {
            el.textContent = systemName;
        });
        const logo = document.querySelector('.sidebar-header .logo');
        if (logo) {
            const isColl = document.body.classList.contains('sidebar-collapsed') ||
                           document.documentElement.classList.contains('sidebar-collapsed');
            logo.setAttribute('title', isColl ? 'คลิกเพื่อขยายเมนู' : systemName);
        }
    }

    function renderConfigFields(config) {
        const metaConfig = config._meta || {};
        const staticKeySet = new Set(metaConfig.staticKeys || [
            'PORT', 'HTTP_PORT', 'ADMIN_PORT', 'DOMAIN_NAME', 'SESSION_SECRET',
            'KEYCLOAK_BASE_URL', 'KEYCLOAK_REALM', 'KEYCLOAK_CLIENT_ID', 'KEYCLOAK_CLIENT_SECRET',
            'KEYCLOAK_REDIRECT_PATH', 'KEYCLOAK_REDIRECT_URI',
            'MONGODB_URI', 'MONGODB_USERNAME', 'MONGODB_PASSWORD',
            'LIGHTRAG_NEO4J_URI', 'LIGHTRAG_NEO4J_USERNAME', 'LIGHTRAG_NEO4J_PASSWORD', 'LIGHTRAG_QDRANT_URL',
            'NEO4J_HTTP_PORT', 'NEO4J_IMAGE', 'QDRANT_IMAGE', 'MONGODB_IMAGE'
        ]);

        configContainer.innerHTML = '';
        const keys = Object.keys(config).filter(k => k !== '_meta');
        
        if (config.SYSTEM_NAME) {
            updateBrandTitle(config.SYSTEM_NAME);
        }

        const liveSupportNav = document.getElementById('nav-live-support');
        if (liveSupportNav) {
            const isLiveSupportEnabled = (config.ENABLE_LIVE_SUPPORT || 'true').toLowerCase() !== 'false';
            liveSupportNav.style.display = isLiveSupportEnabled ? '' : 'none';
        }
        
        const groups = {
            '🏷️ 1. ข้อมูลระบบและแบรนด์ (System Identity)': ['SYSTEM_NAME', 'ENABLE_LIVE_SUPPORT'],
            '🤖 2. แพลตฟอร์มและโมเดลแชท AI (Chatbot & Platform)': ['BOT_PLATFORM', 'CHATBOT_LLM_BASE_URL', 'CHATBOT_LLM_API_KEY', 'CHATBOT_MODEL_NAME', 'BYPASS_AGENT_LLM'],
            '📱 3. บัญชี LINE OA (LINE Official Account)': ['LINE_CHANNEL_ACCESS_TOKEN', 'LINE_CHANNEL_SECRET'],
            '💬 4. บัญชี Telegram (Telegram Bot)': ['TELEGRAM_BOT_TOKEN'],
            '🧠 5. ฐานความรู้ LightRAG (Knowledge Retrieval)': ['LIGHTRAG_QUERY_MODE', 'LIGHTRAG_RESPONSE_TYPE', 'LIGHTRAG_SUMMARY_LANGUAGE', 'LIGHTRAG_WORKSPACE', 'LIGHTRAG_API_URL', 'LIGHTRAG_LLM_BINDING', 'LIGHTRAG_LLM_BASE_URL', 'LIGHTRAG_LLM_API_KEY', 'LIGHTRAG_LLM_MODEL', 'LIGHTRAG_EMBEDDING_BINDING', 'LIGHTRAG_EMBEDDING_MODEL', 'LIGHTRAG_EMBEDDING_DIM'],
            '🔐 6. สิทธิ์แอดมินและรหัสผ่านสำรอง (Admin Access)': ['ADMIN_EMAILS', 'LOCAL_ADMIN_PASSWORD']
        };

        const groupedKeys = new Set();
        const groupSections = {};

        for (const [groupName, groupKeys] of Object.entries(groups)) {
            const availableKeys = groupKeys.filter(k => keys.includes(k));
            if (availableKeys.length === 0) continue;

            // Dynamic groups only
            const groupSection = document.createElement('div');
            groupSection.className = 'config-group-section';
            groupSection.setAttribute('data-group-name', groupName);
            
            const groupTitle = document.createElement('h4');
            groupTitle.className = 'config-group-title';
            groupTitle.innerHTML = `${groupName} <span style="font-size: 12px; font-weight: normal; color: var(--success); margin-left: 8px;">(บันทึกใน Database • มีผลทันที)</span>`;
            groupSection.appendChild(groupTitle);

            const groupGrid = document.createElement('div');
            groupGrid.className = 'form-grid';
            
            availableKeys.forEach(key => {
                groupedKeys.add(key);
                const isReadOnly = staticKeySet.has(key);
                groupGrid.appendChild(createField(key, config[key], isReadOnly));
            });

            groupSection.appendChild(groupGrid);
            configContainer.appendChild(groupSection);
            groupSections[groupName] = groupSection;
        }

        // Add remaining keys to "Other Config"
        const otherKeys = keys.filter(k => !groupedKeys.has(k) && k.trim() !== '');
        if (otherKeys.length > 0) {
            const groupSection = document.createElement('div');
            groupSection.className = 'config-group-section';
            
            const groupTitle = document.createElement('h4');
            groupTitle.className = 'config-group-title';
            groupTitle.textContent = '🔧 Other Config';
            groupSection.appendChild(groupTitle);

            const groupGrid = document.createElement('div');
            groupGrid.className = 'form-grid';
            
            otherKeys.forEach(key => {
                const isReadOnly = staticKeySet.has(key);
                groupGrid.appendChild(createField(key, config[key], isReadOnly));
            });

            groupSection.appendChild(groupGrid);
            configContainer.appendChild(groupSection);
        }

        // Apply initial platform visibility
        updatePlatformVisibility(groupSections);
    }

    function updatePlatformVisibility(groupSections) {
        const platformSelect = document.getElementById('BOT_PLATFORM');
        if (!platformSelect) return;

        const currentPlatform = platformSelect.value || 'line';
        const visibleGroups = platformVisibility[currentPlatform] || [];

        // LINE and Telegram config groups should show/hide based on platform
        const conditionalGroups = ['📱 3. บัญชี LINE OA (LINE Official Account)', '💬 4. บัญชี Telegram (Telegram Bot)'];
        
        for (const groupName of conditionalGroups) {
            const section = groupSections[groupName];
            if (!section) continue;

            if (visibleGroups.includes(groupName)) {
                section.style.display = '';
                section.style.opacity = '1';
            } else {
                section.style.display = 'none';
                section.style.opacity = '0';
            }
        }
    }

    function createField(key, value, isReadOnly = false) {
        const meta = fieldMeta[key] || {};
        const group = document.createElement('div');
        group.className = 'form-group';
        
        const label = document.createElement('label');
        label.htmlFor = key;

        const badge = `<span style="font-size: 10px; background: rgba(16, 185, 129, 0.15); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 4px; padding: 1px 6px; margin-left: 6px;">⚡ Real-time DB</span>`;

        label.innerHTML = `<span>${meta.label || key}</span> <code style="font-size: 11px; color: var(--text-muted); font-weight: normal; margin-left: 4px;">(${key})</code> ${badge}`;
        
        let cleanValue = value;
        let comment = '';
        const commentIndex = value.indexOf('#');
        if (commentIndex !== -1 && !value.startsWith('http') && !value.includes('://')) {
            cleanValue = value.substring(0, commentIndex).trim();
            comment = value.substring(commentIndex).trim();
        }

        let input;

        // Render as dropdown for specific keys
        if (selectOptions[key] && !isReadOnly) {
            input = document.createElement('select');
            input.id = key;
            input.name = key;
            input.className = 'form-control';

            selectOptions[key].forEach(opt => {
                const option = document.createElement('option');
                option.value = opt.value;
                option.textContent = opt.label;
                if (opt.value === cleanValue) {
                    option.selected = true;
                }
                input.appendChild(option);
            });

            // Add change listener to update visibility of platform config groups and live support
            input.addEventListener('change', () => {
                if (key === 'ENABLE_LIVE_SUPPORT') {
                    const liveSupportNav = document.getElementById('nav-live-support');
                    if (liveSupportNav) {
                        liveSupportNav.style.display = input.value !== 'false' ? '' : 'none';
                    }
                }
                const allGroupSections = {};
                document.querySelectorAll('.config-group-section').forEach(sec => {
                    const name = sec.getAttribute('data-group-name');
                    if (name) allGroupSections[name] = sec;
                });
                updatePlatformVisibility(allGroupSections);
            });
        } else {
            // Standard text/password input
            input = document.createElement('input');
            input.type = 'text';
            input.id = key;
            input.name = key;
            input.className = 'form-control';
            input.value = cleanValue;

            if (key.includes('SECRET') || key.includes('KEY') || key.includes('TOKEN') || key.includes('PASSWORD')) {
                input.type = 'password';
                input.placeholder = '••••••••••••••••';
            }
        }

        if (isReadOnly) {
            input.readOnly = true;
            input.style.opacity = '0.7';
            input.style.cursor = 'not-allowed';
            input.title = 'ค่านี้เป็นโครงสร้างพื้นฐานระดับ Docker/Server กรุณาแก้ไขผ่าน Coolify หรือ .env บน Server';
        }

        group.appendChild(label);
        group.appendChild(input);
        
        let helperText = meta.desc || comment;
        if (isReadOnly) {
            helperText = (helperText ? helperText + ' • ' : '') + '⚠️ โครงสร้างพื้นฐานระดับ Docker/Server: แก้ไขผ่าน Coolify หรือไฟล์ .env บน Server';
        }

        if (helperText) {
            const helper = document.createElement('small');
            helper.style.color = isReadOnly ? '#94a3b8' : 'var(--text-muted)';
            helper.style.fontSize = '12px';
            helper.style.marginTop = '4px';
            helper.style.display = 'block';
            helper.textContent = helperText;
            group.appendChild(helper);
        }

        return group;
    }

    configForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const formData = new FormData(configForm);
        const newConfig = {};
        
        formData.forEach((value, key) => {
            newConfig[key] = value.trim();
            
            // Attempt to restore original comment if present and value hasn't changed
            const originalVal = currentConfigData[key] || '';
            const cIndex = originalVal.indexOf('#');
            if (cIndex !== -1 && !originalVal.startsWith('http') && !originalVal.includes('://')) {
                const origClean = originalVal.substring(0, cIndex).trim();
                if (origClean === value.trim()) {
                    newConfig[key] = originalVal; // restore full string with comment
                }
            }
        });

        const originalBtnText = btnSave.innerHTML;
        btnSave.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Saving...';
        btnSave.disabled = true;

        try {
            const response = await fetch(BASE_PATH + '/api/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newConfig)
            });
            const result = await response.json();
            
            if (response.ok) {
                showToast(result.message || 'Configuration saved successfully!');
            } else {
                throw new Error(result.error || 'Failed to save');
            }
        } catch (error) {
            showToast(error.message, true);
        } finally {
            btnSave.innerHTML = originalBtnText;
            btnSave.disabled = false;
        }
    });

    btnRefresh.addEventListener('click', loadConfig);

    async function checkAuth() {
        try {
            const res = await fetch(BASE_PATH + '/api/me');
            if (res.status === 401) {
                window.location.href = BASE_PATH + '/login';
                return;
            }
            if (res.ok) {
                const data = await res.json();
                if (data.authenticated && data.user) {
                    const badge = document.getElementById('user-info-badge');
                    const emailDisplay = document.getElementById('user-email-display');
                    if (badge && emailDisplay) {
                        emailDisplay.textContent = data.user.email || data.user.name || 'Admin';
                        badge.style.display = 'flex';
                    }
                }
            }
        } catch (e) {
            console.error('Auth check error:', e);
        }
    }

    // Initial load
    checkAuth();
    loadConfig();

});
