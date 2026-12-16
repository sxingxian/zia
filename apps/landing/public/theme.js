// runs before first paint so a saved light/dark choice never flashes
try { var t = localStorage.getItem('zia-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
