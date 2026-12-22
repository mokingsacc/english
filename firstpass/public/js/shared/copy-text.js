// Copies text to the clipboard; the second way is for a browser that refuses the first. Answers whether it was copied.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* the fallback below */ }
  try {
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(t); t.select();
    const ok = document.execCommand && document.execCommand('copy');
    t.remove();
    return !!ok;
  } catch (e) { return false; }
}
