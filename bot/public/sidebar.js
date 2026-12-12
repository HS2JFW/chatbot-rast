// sidebar.js - Unified collapsible sidebar and brand identity logic
(function() {
    function getSystemName() {
        return localStorage.getItem('system_name') || 'BU TechBot';
    }

    function getSystemVersion() {
        return localStorage.getItem('system_version') || 'v1.1.1';
    }

    function isCollapsed() {
        return localStorage.getItem('sidebar_collapsed') === 'true';
    }

    function applySystemVersion(version) {
        if (!version) return;
        localStorage.setItem('system_version', version);
        document.querySelectorAll('.brand-version').forEach(function(el) {
            el.textContent = version;
        });
    }

    function applySystemName(name) {
        if (!name) return;
        localStorage.setItem('system_name', name);

        // Update all brand name elements
        document.querySelectorAll('.brand-name').forEach(function(el) {
            el.textContent = name;
        });

        // Update document title dynamically
        if (document.title.includes('BU TechBot')) {
            document.title = document.title.replace(/BU TechBot/g, name);
        }

        // Update logo tooltip
        const logo = document.querySelector('.sidebar-header .logo');
        if (logo) {
            const collapsed = document.body.classList.contains('sidebar-collapsed') ||
                              document.documentElement.classList.contains('sidebar-collapsed');
            logo.setAttribute('title', collapsed ? 'คลิกเพื่อขยายเมนู' : name);
        }
    }

    function applySidebarState(collapsed) {
        if (collapsed) {
            document.body.classList.add('sidebar-collapsed');
            document.documentElement.classList.add('sidebar-collapsed');
        } else {
            document.body.classList.remove('sidebar-collapsed');
            document.documentElement.classList.remove('sidebar-collapsed');
        }

        // Update titles/tooltips
        const toggleBtn = document.getElementById('sidebar-toggle');
        const footerBtn = document.getElementById('sidebar-footer-toggle');
        const logo = document.querySelector('.sidebar-header .logo');
        const currentSysName = getSystemName();

        if (toggleBtn) {
            toggleBtn.setAttribute('title', collapsed ? 'ขยายเมนู' : 'ย่อเมนู');
        }
        if (footerBtn) {
            footerBtn.setAttribute('data-tooltip', collapsed ? 'ขยายเมนู' : 'ย่อเมนู');
            footerBtn.setAttribute('title', collapsed ? 'ขยายเมนู' : 'ย่อเมนู');
        }
        if (logo) {
            logo.setAttribute('title', collapsed ? 'คลิกเพื่อขยายเมนู' : currentSysName);
        }
    }

    function toggleSidebar() {
        const currentlyCollapsed = document.documentElement.classList.contains('sidebar-collapsed') ||
                                   document.body.classList.contains('sidebar-collapsed');
        const nextState = !currentlyCollapsed;
        applySidebarState(nextState);
        localStorage.setItem('sidebar_collapsed', nextState ? 'true' : 'false');

        // Dispatch window resize after transition finishes to let Chart.js and layouts adjust
        setTimeout(function() {
            window.dispatchEvent(new Event('resize'));
        }, 260);
    }

    window.ADMIN_BASE_PATH = window.ADMIN_BASE_PATH !== undefined 
        ? window.ADMIN_BASE_PATH 
        : (window.location.pathname.startsWith('/manage') ? '/manage' : '');

    function fetchSystemInfo() {
        const basePath = window.ADMIN_BASE_PATH || '';
        fetch(basePath + '/api/info?_t=' + Date.now(), { cache: 'no-store' })
            .then(function(res) {
                if (!res.ok) throw new Error('Failed to fetch info');
                return res.json();
            })
            .then(function(info) {
                if (info && info.systemName) {
                    applySystemName(info.systemName);
                }
                if (info && info.version) {
                    applySystemVersion(info.version);
                }
            })
            .catch(function(err) {
                // Keep cached or default name/version on failure
            });
    }

    function initSidebar() {
        // Adjust internal navigation links according to current BASE_PATH
        const basePath = window.ADMIN_BASE_PATH || '';
        if (basePath) {
            document.querySelectorAll('.sidebar-nav a, .header-actions a, .actions a, .btn-logout').forEach(function(a) {
                if (a.id === 'openwebui-link') return; // Keep Open WebUI pointing to /
                const href = a.getAttribute('href');
                if (href && href.startsWith('/') && !href.startsWith(basePath)) {
                    a.setAttribute('href', basePath + href);
                }
            });
        }

        // Apply cached brand and sidebar state immediately
        applySystemName(getSystemName());
        applySystemVersion(getSystemVersion());
        applySidebarState(isCollapsed());

        // Fetch latest system info to ensure synchronization
        fetchSystemInfo();

        // Attach listeners to all toggle triggers
        const toggleTriggers = [
            document.getElementById('sidebar-toggle'),
            document.getElementById('topbar-sidebar-toggle'),
            document.getElementById('sidebar-footer-toggle')
        ];

        toggleTriggers.forEach(function(btn) {
            if (btn) {
                btn.addEventListener('click', function(e) {
                    e.preventDefault();
                    toggleSidebar();
                });
            }
        });

        // Clicking logo when collapsed expands sidebar
        const logo = document.querySelector('.sidebar-header .logo');
        if (logo) {
            logo.addEventListener('click', function(e) {
                if (document.body.classList.contains('sidebar-collapsed') ||
                    document.documentElement.classList.contains('sidebar-collapsed')) {
                    e.preventDefault();
                    toggleSidebar();
                }
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSidebar);
    } else {
        initSidebar();
    }

    // Expose globally
    window.toggleSidebar = toggleSidebar;
    window.applySystemName = applySystemName;
    window.getSystemName = getSystemName;
})();
