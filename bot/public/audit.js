/**
 * Audit Log & Analytics Dashboard Controller
 */

document.addEventListener('DOMContentLoaded', () => {
    const BASE_PATH = window.ADMIN_BASE_PATH !== undefined 
        ? window.ADMIN_BASE_PATH 
        : (window.location.pathname.startsWith('/manage') ? '/manage' : '');

    // ─── Theme Management ────────────────────────────────────────────────────────
    const themeToggleBtn = document.getElementById('theme-toggle');
    const htmlEl = document.documentElement;

    const savedTheme = localStorage.getItem('theme') || 'dark';
    htmlEl.setAttribute('data-theme', savedTheme);
    updateThemeIcon(savedTheme);

    themeToggleBtn.addEventListener('click', () => {
        const currentTheme = htmlEl.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        htmlEl.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
        updateThemeIcon(newTheme);
        updateChartThemeColors(newTheme);
    });

    function updateThemeIcon(theme) {
        if (!themeToggleBtn) return;
        const icon = themeToggleBtn.querySelector('i');
        if (icon) {
            if (theme === 'dark') {
                icon.className = 'fa-solid fa-sun';
            } else {
                icon.className = 'fa-solid fa-moon';
            }
        }
    }

    // ─── User Profile & Brand Info ────────────────────────────────────────────────
    fetch(BASE_PATH + '/api/me')
        .then(res => res.json())
        .then(data => {
            if (data.authenticated && data.user) {
                const userBadge = document.getElementById('user-info-badge');
                const userEmail = document.getElementById('user-email-display');
                if (userBadge && userEmail) {
                    userEmail.textContent = data.user.name || data.user.email || 'Admin';
                    userBadge.style.display = 'inline-flex';
                }
            }
        }).catch(console.error);

    fetch(BASE_PATH + '/api/info')
        .then(res => res.json())
        .then(info => {
            if (info.systemName) {
                document.title = `Audit Log & Analytics - ${info.systemName}`;
                document.querySelectorAll('.brand-name').forEach(el => el.textContent = info.systemName);
                localStorage.setItem('system_name', info.systemName);
            }
            const liveSupportNav = document.getElementById('nav-live-support');
            if (liveSupportNav && info.enableLiveSupport === false) {
                liveSupportNav.style.display = 'none';
            }
            const openwebuiLink = document.getElementById('openwebui-link');
            if (openwebuiLink) {
                const protocol = window.location.protocol || 'http:';
                const host = window.location.hostname || 'localhost';
                openwebuiLink.href = `${protocol}//${host}/`;
            }
        }).catch(console.error);

    // ─── Chart Instances ──────────────────────────────────────────────────────────
    let chartTrendsInstance = null;
    let chartPlatformInstance = null;
    let chartResolutionInstance = null;
    let chartLatencyInstance = null;

    function getThemeChartOptions(theme) {
        const isDark = theme === 'dark';
        return {
            textColor: isDark ? '#94a3b8' : '#64748b',
            gridColor: isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.06)'
        };
    }

    function updateChartThemeColors(theme) {
        const { textColor, gridColor } = getThemeChartOptions(theme);
        [chartTrendsInstance, chartPlatformInstance, chartResolutionInstance, chartLatencyInstance].forEach(chart => {
            if (!chart) return;
            if (chart.options.scales) {
                Object.values(chart.options.scales).forEach(scale => {
                    if (scale.ticks) scale.ticks.color = textColor;
                    if (scale.grid) scale.grid.color = gridColor;
                });
            }
            if (chart.options.plugins && chart.options.plugins.legend) {
                chart.options.plugins.legend.labels.color = textColor;
            }
            chart.update();
        });
    }

    // Platform Icon Helper
    function getPlatformIcon(platform) {
        if (platform === 'Telegram') {
            return '<i class="fa-brands fa-telegram" style="color: #229ED9;" title="Telegram"></i> Telegram';
        }
        if (platform === 'OpenWebUI') {
            return '<i class="fa-solid fa-globe" style="color: #3b82f6;" title="Open WebUI"></i> Open WebUI';
        }
        if (platform === 'Widget' || platform === 'WEB_WIDGET' || platform === 'web') {
            return '<i class="fa-solid fa-comments" style="color: #8b5cf6;" title="Widget"></i> Widget';
        }
        return '<i class="fa-brands fa-line" style="color: #00C300;" title="LINE"></i> LINE';
    }

    // ─── 1. Load KPI Metrics ─────────────────────────────────────────────────────
    async function loadKPIs() {
        try {
            const res = await fetch(BASE_PATH + '/api/analytics/kpi');
            if (!res.ok) return;
            const data = await res.json();

            document.getElementById('kpi-total-queries').textContent = Number(data.totalQueries || 0).toLocaleString();
            document.getElementById('kpi-sub-today').innerHTML = `<i class="fa-solid fa-arrow-trend-up"></i> <strong>${Number(data.queries24h || 0).toLocaleString()}</strong> in last 24h`;
            document.getElementById('kpi-match-rate').textContent = `${data.matchRate || 0}%`;
            document.getElementById('kpi-avg-latency').textContent = `${Number(data.avgLatencyMs || 0).toLocaleString()} ms`;
            document.getElementById('kpi-unique-users').textContent = Number(data.uniqueUsers || 0).toLocaleString();
        } catch (e) {
            console.error('Failed to load KPIs:', e);
        }
    }

    // ─── 2. Load Charts ──────────────────────────────────────────────────────────
    async function loadCharts() {
        try {
            const res = await fetch(BASE_PATH + '/api/analytics/charts');
            if (!res.ok) return;
            const data = await res.json();
            const currentTheme = htmlEl.getAttribute('data-theme') || 'dark';
            const { textColor, gridColor } = getThemeChartOptions(currentTheme);

            // Chart 1: Trends
            const trendsLabels = (data.trends || []).map(t => t._id);
            const trendsTotal = (data.trends || []).map(t => t.total);
            const trendsFound = (data.trends || []).map(t => t.found);

            const ctxTrends = document.getElementById('chart-trends').getContext('2d');
            if (chartTrendsInstance) chartTrendsInstance.destroy();
            chartTrendsInstance = new Chart(ctxTrends, {
                type: 'line',
                data: {
                    labels: trendsLabels.length > 0 ? trendsLabels : ['No Data'],
                    datasets: [
                        {
                            label: 'Total Queries',
                            data: trendsTotal.length > 0 ? trendsTotal : [0],
                            borderColor: '#3b82f6',
                            backgroundColor: 'rgba(59, 130, 246, 0.1)',
                            fill: true,
                            tension: 0.3,
                            borderWidth: 2
                        },
                        {
                            label: 'Answered from KM',
                            data: trendsFound.length > 0 ? trendsFound : [0],
                            borderColor: '#10b981',
                            backgroundColor: 'transparent',
                            tension: 0.3,
                            borderWidth: 2,
                            borderDash: [5, 5]
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { labels: { color: textColor } }
                    },
                    scales: {
                        x: { grid: { color: gridColor }, ticks: { color: textColor } },
                        y: { grid: { color: gridColor }, ticks: { color: textColor, stepSize: 1 }, beginAtZero: true }
                    }
                }
            });

            // Chart 2: Platform Distribution
            const platformLabels = (data.platformShare || []).map(p => p._id);
            const platformCounts = (data.platformShare || []).map(p => p.count);
            const platformColors = platformLabels.map(p => {
                if (p === 'LINE') return '#00C300';
                if (p === 'Telegram') return '#229ED9';
                if (p === 'OpenWebUI') return '#3b82f6';
                if (p === 'Widget' || p === 'WEB_WIDGET') return '#8b5cf6';
                return '#9ca3af';
            });

            const ctxPlatform = document.getElementById('chart-platform').getContext('2d');
            if (chartPlatformInstance) chartPlatformInstance.destroy();
            chartPlatformInstance = new Chart(ctxPlatform, {
                type: 'doughnut',
                data: {
                    labels: platformLabels.length > 0 ? platformLabels : ['None'],
                    datasets: [{
                        data: platformCounts.length > 0 ? platformCounts : [1],
                        backgroundColor: platformColors.length > 0 ? platformColors : ['#64748b'],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'bottom', labels: { color: textColor } }
                    }
                }
            });

            // Chart 3: Resolution Breakdown
            const resLabelsMap = {
                'bot_rag': 'KM RAG Match',
                'bot_bypass': 'KM Direct Bypass',
                'bot_fallback': 'IT Support Card',
                'handover_intent': 'Human Handover',
                'human': 'Admin Live Reply',
                'webui_chat': 'Open WebUI Sync'
            };
            const resColorsMap = {
                'bot_rag': '#10b981',
                'bot_bypass': '#06b6d4',
                'bot_fallback': '#f59e0b',
                'handover_intent': '#ef4444',
                'human': '#8b5cf6',
                'webui_chat': '#3b82f6'
            };

            const resolutionLabels = (data.resolutionBreakdown || []).map(r => resLabelsMap[r._id] || r._id);
            const resolutionCounts = (data.resolutionBreakdown || []).map(r => r.count);
            const resolutionColors = (data.resolutionBreakdown || []).map(r => resColorsMap[r._id] || '#64748b');

            const ctxResolution = document.getElementById('chart-resolution').getContext('2d');
            if (chartResolutionInstance) chartResolutionInstance.destroy();
            chartResolutionInstance = new Chart(ctxResolution, {
                type: 'pie',
                data: {
                    labels: resolutionLabels.length > 0 ? resolutionLabels : ['None'],
                    datasets: [{
                        data: resolutionCounts.length > 0 ? resolutionCounts : [1],
                        backgroundColor: resolutionColors.length > 0 ? resolutionColors : ['#64748b'],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'bottom', labels: { color: textColor } }
                    }
                }
            });

            // Chart 4: Latency by Platform
            const latencyLabels = (data.latencyByPlatform || []).map(l => l._id);
            const latencyValues = (data.latencyByPlatform || []).map(l => Math.round(l.avgLatency));

            const ctxLatency = document.getElementById('chart-latency').getContext('2d');
            if (chartLatencyInstance) chartLatencyInstance.destroy();
            chartLatencyInstance = new Chart(ctxLatency, {
                type: 'bar',
                data: {
                    labels: latencyLabels.length > 0 ? latencyLabels : ['None'],
                    datasets: [{
                        label: 'Avg Response Time (ms)',
                        data: latencyValues.length > 0 ? latencyValues : [0],
                        backgroundColor: '#8b5cf6',
                        borderRadius: 6
                    }]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false }
                    },
                    scales: {
                        x: { grid: { color: gridColor }, ticks: { color: textColor }, beginAtZero: true },
                        y: { grid: { color: gridColor }, ticks: { color: textColor } }
                    }
                }
            });

        } catch (e) {
            console.error('Failed to load charts:', e);
        }
    }

    // ─── 3. Load Actionable Insights ─────────────────────────────────────────────
    async function loadInsights() {
        try {
            const res = await fetch(BASE_PATH + '/api/analytics/unanswered');
            if (!res.ok) return;
            const data = await res.json();

            // Unanswered Questions Table
            const tbodyUnanswered = document.querySelector('#table-unanswered tbody');
            if (tbodyUnanswered) {
                if (!data.unanswered || data.unanswered.length === 0) {
                    tbodyUnanswered.innerHTML = '<tr><td colspan="4" class="text-center text-muted" style="padding: 20px;"><i class="fa-solid fa-circle-check" style="color: #10b981;"></i> All questions successfully answered!</td></tr>';
                } else {
                    tbodyUnanswered.innerHTML = data.unanswered.map(item => {
                        const timeStr = new Date(item.timestamp).toLocaleString();
                        const queryEsc = escapeHtml(item.query || '');
                        return `
                            <tr>
                                <td class="text-muted" style="font-size: 11px;">${timeStr}</td>
                                <td>${getPlatformIcon(item.platform)}</td>
                                <td class="table-text-truncate" title="${queryEsc}"><strong>${queryEsc}</strong></td>
                                <td style="text-align: center;">
                                    <button class="btn btn-outline btn-xs" onclick="copyText('${escapeHtml(item.query)}', this)" title="Copy Question">
                                        <i class="fa-solid fa-copy"></i>
                                    </button>
                                </td>
                            </tr>
                        `;
                    }).join('');
                }
            }

            // Top Active Users Table
            const tbodyUsers = document.querySelector('#table-top-users tbody');
            if (tbodyUsers) {
                if (!data.topUsers || data.topUsers.length === 0) {
                    tbodyUsers.innerHTML = '<tr><td colspan="4" class="text-center text-muted">No users found</td></tr>';
                } else {
                    tbodyUsers.innerHTML = data.topUsers.map(u => {
                        const lastActive = u.lastSeen ? new Date(u.lastSeen).toLocaleDateString() : '-';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(u.userName || u._id)}</strong></td>
                                <td>${getPlatformIcon(u.platform)}</td>
                                <td style="text-align: right;"><span class="badge badge-primary">${u.count}</span></td>
                                <td class="text-muted" style="font-size: 11px;">${lastActive}</td>
                            </tr>
                        `;
                    }).join('');
                }
            }

        } catch (e) {
            console.error('Failed to load insights:', e);
        }
    }

    // ─── 4. Audit Log Explorer (Table, Filter, Pagination) ───────────────────────
    let currentPage = 1;
    let currentLimit = 20;
    let currentLogsData = [];

    const searchInput = document.getElementById('filter-search');
    const platformSelect = document.getElementById('filter-platform');
    const ragStatusSelect = document.getElementById('filter-rag-status');
    const fromDateInput = document.getElementById('filter-from-date');
    const toDateInput = document.getElementById('filter-to-date');
    const resetFiltersBtn = document.getElementById('btn-reset-filters');
    const limitSelect = document.getElementById('pagination-limit');
    const prevPageBtn = document.getElementById('btn-prev-page');
    const nextPageBtn = document.getElementById('btn-next-page');
    const pageIndicator = document.getElementById('page-indicator');
    const paginationInfo = document.getElementById('pagination-info');
    const logTbody = document.getElementById('audit-log-tbody');
    const refreshLogsBtn = document.getElementById('btn-refresh-logs');
    const exportCsvBtn = document.getElementById('btn-export-csv');

    async function fetchAuditLogs() {
        if (!logTbody) return;
        logTbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted" style="padding: 24px;"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading audit logs...</td></tr>';

        const params = new URLSearchParams({
            page: currentPage,
            limit: currentLimit,
            search: searchInput.value.trim(),
            platform: platformSelect.value,
            ragStatus: ragStatusSelect.value,
            fromDate: fromDateInput.value,
            toDate: toDateInput.value
        });

        try {
            const res = await fetch(`${BASE_PATH}/api/audit-logs?${params.toString()}`);
            if (!res.ok) {
                logTbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger">Failed to load logs</td></tr>';
                return;
            }

            const data = await res.json();
            currentLogsData = data.logs || [];
            const pagination = data.pagination || { total: 0, totalPages: 1 };

            if (currentLogsData.length === 0) {
                logTbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted" style="padding: 28px;"><i class="fa-solid fa-magnifying-glass"></i> No audit logs found matching criteria</td></tr>';
            } else {
                logTbody.innerHTML = currentLogsData.map((log, idx) => {
                    const timeStr = new Date(log.timestamp).toLocaleString();
                    const queryEsc = escapeHtml(log.query || '');
                    const answerEsc = escapeHtml(log.answer || '');
                    
                    let statusBadge = '';
                    if (log.resolution === 'human') {
                        statusBadge = '<span class="badge badge-info"><i class="fa-solid fa-user-tie"></i> Admin Reply</span>';
                    } else if (log.rag && log.rag.foundAnswer) {
                        statusBadge = '<span class="badge badge-success"><i class="fa-solid fa-check"></i> Found</span>';
                    } else {
                        statusBadge = '<span class="badge badge-danger"><i class="fa-solid fa-triangle-exclamation"></i> Unanswered</span>';
                    }

                    const latencyStr = log.responseTimeMs ? `${log.responseTimeMs}ms` : '-';

                    return `
                        <tr>
                            <td class="text-muted" style="font-size: 11px;">${timeStr}</td>
                            <td>${getPlatformIcon(log.platform)}</td>
                            <td><strong>${escapeHtml(log.userName || log.userId)}</strong></td>
                            <td class="table-text-truncate" title="${queryEsc}">${queryEsc}</td>
                            <td class="table-text-truncate" title="${answerEsc}">${answerEsc || '<em class="text-muted">(No response text)</em>'}</td>
                            <td style="text-align: center;">${statusBadge}</td>
                            <td style="text-align: right; font-size: 11px;" class="text-muted">${latencyStr}</td>
                            <td style="text-align: center;">
                                <button class="btn btn-outline btn-xs" onclick="viewLogDetail(${idx})" title="View Details">
                                    <i class="fa-solid fa-eye"></i>
                                </button>
                            </td>
                        </tr>
                    `;
                }).join('');
            }

            // Pagination info
            const startItem = pagination.total === 0 ? 0 : (currentPage - 1) * currentLimit + 1;
            const endItem = Math.min(pagination.total, currentPage * currentLimit);
            paginationInfo.textContent = `Showing ${startItem} to ${endItem} of ${pagination.total} entries`;
            pageIndicator.textContent = `Page ${currentPage} of ${pagination.totalPages || 1}`;

            prevPageBtn.disabled = currentPage <= 1;
            nextPageBtn.disabled = currentPage >= pagination.totalPages;

        } catch (e) {
            console.error('Failed to fetch audit logs:', e);
            logTbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger">Error loading audit logs</td></tr>';
        }
    }

    // Debounced search
    let searchTimeout = null;
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
            currentPage = 1;
            fetchAuditLogs();
        }, 350);
    });

    [platformSelect, ragStatusSelect, fromDateInput, toDateInput].forEach(el => {
        el.addEventListener('change', () => {
            currentPage = 1;
            fetchAuditLogs();
        });
    });

    resetFiltersBtn.addEventListener('click', () => {
        searchInput.value = '';
        platformSelect.value = 'all';
        ragStatusSelect.value = 'all';
        fromDateInput.value = '';
        toDateInput.value = '';
        currentPage = 1;
        fetchAuditLogs();
    });

    limitSelect.addEventListener('change', () => {
        currentLimit = parseInt(limitSelect.value);
        currentPage = 1;
        fetchAuditLogs();
    });

    prevPageBtn.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            fetchAuditLogs();
        }
    });

    nextPageBtn.addEventListener('click', () => {
        currentPage++;
        fetchAuditLogs();
    });

    refreshLogsBtn.addEventListener('click', () => {
        loadKPIs();
        loadCharts();
        loadInsights();
        fetchAuditLogs();
    });

    exportCsvBtn.addEventListener('click', () => {
        window.location.href = BASE_PATH + '/api/audit-logs/export';
    });

    // ─── 5. Log Detail Modal ─────────────────────────────────────────────────────
    const modal = document.getElementById('log-detail-modal');
    const modalCloseBtn = document.getElementById('modal-close-btn');
    const modalOkBtn = document.getElementById('modal-ok-btn');

    window.viewLogDetail = function(index) {
        const log = currentLogsData[index];
        if (!log) return;

        document.getElementById('detail-time').textContent = new Date(log.timestamp).toLocaleString();
        document.getElementById('detail-platform').innerHTML = getPlatformIcon(log.platform);
        document.getElementById('detail-user').textContent = `${log.userName || '-'} (${log.userId})`;
        document.getElementById('detail-latency').textContent = log.responseTimeMs ? `${log.responseTimeMs} ms (RAG: ${log.rag?.durationMs || 0} ms)` : '-';
        document.getElementById('detail-rag-status').innerHTML = log.rag?.foundAnswer
            ? '<span class="badge badge-success">Found in Knowledge Base</span>'
            : '<span class="badge badge-danger">Unanswered / Fallback</span>';
        document.getElementById('detail-resolution').textContent = log.resolution || '-';

        document.getElementById('detail-query').textContent = log.query || '(Empty query)';
        document.getElementById('detail-answer').textContent = log.answer || '(No answer recorded)';

        modal.style.display = 'flex';
    };

    function closeModal() {
        modal.style.display = 'none';
    }

    modalCloseBtn.addEventListener('click', closeModal);
    modalOkBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    // ─── 6. Auto-Refresh & Interval Controller ────────────────────────────────────
    const intervalSelect = document.getElementById('select-refresh-interval');
    const btnRefreshLogs = document.getElementById('btn-refresh-logs');
    const refreshIcon = document.getElementById('refresh-icon');
    const refreshCountdownEl = document.getElementById('refresh-countdown');
    const lastUpdatedBadge = document.getElementById('dashboard-last-updated');

    let refreshIntervalMinutes = 1;
    let isAutoRefreshEnabled = true;
    let countdownSeconds = 60;
    let countdownTicker = null;
    let isRefreshing = false;

    function formatCountdown(sec) {
        if (sec <= 0) return '';
        if (sec < 60) return `(${sec}s)`;
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `(${m}m ${s < 10 ? '0' : ''}${s}s)`;
    }

    function updateLastUpdatedTime() {
        if (lastUpdatedBadge) {
            const now = new Date();
            const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            lastUpdatedBadge.innerHTML = `<i class="fa-regular fa-clock"></i> อัปเดตล่าสุด: ${timeStr}`;
        }
    }

    async function refreshAllData(isManual = false) {
        if (isRefreshing) return;
        isRefreshing = true;
        if (refreshIcon) refreshIcon.classList.add('fa-spin');

        try {
            await Promise.allSettled([
                loadKPIs(),
                loadCharts(),
                loadInsights(),
                fetchAuditLogs()
            ]);
            updateLastUpdatedTime();
        } catch (err) {
            console.error('Error refreshing dashboard:', err);
        } finally {
            setTimeout(() => {
                if (refreshIcon) refreshIcon.classList.remove('fa-spin');
                isRefreshing = false;
            }, 500);
        }
    }

    function startAutoRefresh() {
        stopAutoRefresh();
        if (!isAutoRefreshEnabled || refreshIntervalMinutes <= 0) {
            if (refreshCountdownEl) refreshCountdownEl.textContent = '';
            return;
        }

        countdownSeconds = Math.round(refreshIntervalMinutes * 60);
        if (refreshCountdownEl) refreshCountdownEl.textContent = formatCountdown(countdownSeconds);

        countdownTicker = setInterval(() => {
            countdownSeconds--;
            if (countdownSeconds <= 0) {
                refreshAllData(false);
                countdownSeconds = Math.round(refreshIntervalMinutes * 60);
            }
            if (refreshCountdownEl) {
                refreshCountdownEl.textContent = formatCountdown(countdownSeconds);
            }
        }, 1000);
    }

    function stopAutoRefresh() {
        if (countdownTicker) {
            clearInterval(countdownTicker);
            countdownTicker = null;
        }
        if (refreshCountdownEl) refreshCountdownEl.textContent = '';
    }

    function handleIntervalChange(value) {
        if (value === 'off') {
            isAutoRefreshEnabled = false;
            stopAutoRefresh();
            localStorage.setItem('audit_refresh_interval', 'off');
        } else {
            const mins = parseFloat(value);
            if (!isNaN(mins) && mins > 0) {
                isAutoRefreshEnabled = true;
                refreshIntervalMinutes = mins;
                startAutoRefresh();
                localStorage.setItem('audit_refresh_interval', String(mins));
            }
        }
    }

    if (intervalSelect) {
        intervalSelect.addEventListener('change', (e) => {
            handleIntervalChange(e.target.value);
        });
    }

    if (btnRefreshLogs) {
        btnRefreshLogs.addEventListener('click', () => {
            refreshAllData(true);
            if (isAutoRefreshEnabled && refreshIntervalMinutes > 0) {
                countdownSeconds = Math.round(refreshIntervalMinutes * 60);
                if (refreshCountdownEl) refreshCountdownEl.textContent = formatCountdown(countdownSeconds);
            }
        });
    }

    // Helper functions
    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    window.copyText = function(text, btn) {
        navigator.clipboard.writeText(text).then(() => {
            const originalHtml = btn.innerHTML;
            btn.innerHTML = '<i class="fa-solid fa-check" style="color: #10b981;"></i>';
            setTimeout(() => { btn.innerHTML = originalHtml; }, 1500);
        });
    };

    // Initial load & setup refresh interval from localStorage
    refreshAllData(false);

    const savedRefreshSetting = localStorage.getItem('audit_refresh_interval');
    if (savedRefreshSetting === 'off') {
        isAutoRefreshEnabled = false;
        if (intervalSelect) intervalSelect.value = 'off';
        stopAutoRefresh();
    } else if (savedRefreshSetting) {
        const mins = parseFloat(savedRefreshSetting);
        if (!isNaN(mins) && mins > 0) {
            isAutoRefreshEnabled = true;
            refreshIntervalMinutes = mins;
            if (intervalSelect) intervalSelect.value = savedRefreshSetting;
            startAutoRefresh();
        }
    } else {
        // Default: 1 min
        isAutoRefreshEnabled = true;
        refreshIntervalMinutes = 1;
        if (intervalSelect) intervalSelect.value = '1';
        startAutoRefresh();
    }
});

