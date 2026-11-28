(function () {
  'use strict'

  var toggle = document.getElementById('navToggle')
  var links = document.getElementById('navLinks')
  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('open')
      toggle.setAttribute('aria-expanded', String(open))
    })
    links.addEventListener('click', function (event) {
      if (event.target && event.target.tagName === 'A') {
        links.classList.remove('open')
        toggle.setAttribute('aria-expanded', 'false')
      }
    })
  }

  var year = document.getElementById('year')
  if (year) year.textContent = String(new Date().getFullYear())

  // Show the real installer size when the file is present next to the site.
  var installer = 'download/NebulaLauncher-Setup-1.1.0.exe'
  var meta = document.getElementById('fileMeta')
  var dpMeta = document.getElementById('dpMeta')

  function formatSize(bytes) {
    if (!bytes) return ''
    var mb = bytes / (1024 * 1024)
    return (mb >= 10 ? Math.round(mb) : mb.toFixed(1)) + ' MB'
  }

  if (meta) {
    fetch(installer, { method: 'HEAD' })
      .then(function (res) {
        if (!res.ok) return null
        var size = Number(res.headers.get('content-length') || 0)
        if (!size) return null
        return size
      })
      .then(function (size) {
        if (!size) return
        meta.textContent = 'Installer · ' + formatSize(size) + ' · no ads · no bundled software'
        if (dpMeta) {
          dpMeta.textContent = 'Windows 10 / 11 · 64-bit · ' + formatSize(size) + ' · installer or portable'
        }
      })
      .catch(function () {
        /* file not built yet — keep the static text */
      })
  }
})()
