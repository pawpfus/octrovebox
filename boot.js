/* Power-on screen: show once per session, tap to skip. Loaded right after the
   #boot element so a skipped boot never flashes. (Separate file because the
   page's Content-Security-Policy blocks inline scripts.) */
(function () {
  var b = document.getElementById('boot');
  if (!b) return;
  var skip = false;
  try {
    skip = !!sessionStorage.getItem('octroBoot')   // already booted this session
      || !!location.search                         // app shortcut (?go=add): get there fast
      || matchMedia('(prefers-reduced-motion: reduce)').matches;
    sessionStorage.setItem('octroBoot', '1');
  } catch (e) {}
  if (skip) { b.remove(); return; }
  b.addEventListener('click', function () { b.remove(); });
  b.addEventListener('animationend', function (e) { if (e.target === b) b.remove(); });
})();
