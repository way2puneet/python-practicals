(function(){
"use strict";
// ---------- tabs, copy, download
document.querySelectorAll('.codebox').forEach(function(box){
  var tabs = box.querySelectorAll('.tab'), panes = box.querySelectorAll('.pane'), dl = box.querySelector('.dl');
  tabs.forEach(function(t){ t.addEventListener('click', function(){
    var k = t.dataset.k;
    tabs.forEach(function(x){ var on = x.dataset.k === k; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
    panes.forEach(function(p){ p.hidden = p.dataset.k !== k; });
  });});
  dl.addEventListener('click', function(){
    var pane = Array.prototype.find.call(panes, function(p){ return !p.hidden; });
    var text = pane.querySelector('pre').textContent;
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text.replace(/\n?$/, '\n')], {type: 'text/plain;charset=utf-8'}));
    a.download = pane.dataset.name; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });
  box.querySelector('.copy').addEventListener('click', function(e){
    var pane = Array.prototype.find.call(panes, function(p){ return !p.hidden; });
    var text = pane.querySelector('pre').textContent, b = e.currentTarget;
    function done(){ b.textContent = 'Copied'; setTimeout(function(){ b.textContent = 'Copy'; }, 1400); }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback(){ var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); done(); }catch(err){} document.body.removeChild(ta); }
  });
});

// ---------- search on the home page
var q = document.getElementById('q');
if (q) {
  var chaps = document.querySelectorAll('.chap'), cnt = document.getElementById('qcount');
  q.addEventListener('input', function(){
    var v = q.value.trim().toLowerCase(), total = 0;
    chaps.forEach(function(c){
      var hits = 0;
      c.querySelectorAll('li').forEach(function(li){ var ok = !v || li.dataset.q.indexOf(v) >= 0; li.hidden = !ok; if (ok) hits++; });
      c.hidden = v && hits === 0; c.open = !!v && hits > 0; total += hits;
    });
    cnt.textContent = v ? (total + (total === 1 ? ' program found' : ' programs found')) : '';
  });
}

// ---------- tab key inside editors inserts four spaces
document.querySelectorAll('textarea.editor').forEach(function(ta){
  ta.dataset.orig = ta.value;
  ta.addEventListener('keydown', function(e){
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); var s = ta.selectionStart, en = ta.selectionEnd; ta.setRangeText('    ', s, en, 'end'); }
  });
});

// ---------- Python runner (Pyodide)
var PRELUDE = [
"import sys, io, os, builtins, linecache, traceback, shutil, base64, importlib",
"WORK = '/home/pyodide/work'",
"def _reset(files):",
"    os.chdir('/home/pyodide')",
"    shutil.rmtree(WORK, ignore_errors=True)",
"    os.makedirs(WORK)",
"    for rel, v in files.items():",
"        path = os.path.join(WORK, rel)",
"        os.makedirs(os.path.dirname(path), exist_ok=True)",
"        if 't' in v:",
"            open(path, 'w', encoding='utf-8', newline='').write(v['t'])",
"        else:",
"            open(path, 'wb').write(base64.b64decode(v['b']))",
"    os.chdir(WORK)",
"    for name, m in list(sys.modules.items()):",
"        f = getattr(m, '__file__', None) or ''",
"        if f.startswith(WORK):",
"            del sys.modules[name]",
"    if WORK not in sys.path:",
"        sys.path.insert(0, WORK)",
"    importlib.invalidate_caches()",
"def _run(code, filename, inputs, argv):",
"    out = io.StringIO()",
"    feed = list(inputs)",
"    def _input(prompt=''):",
"        out.write(str(prompt))",
"        if feed:",
"            v = feed.pop(0)",
"        else:",
"            import js",
"            v = js.prompt(str(prompt) or 'Input')",
"            if v is None:",
"                raise EOFError('no input given')",
"        out.write(str(v) + '\\n')",
"        return str(v)",
"    saved = (sys.stdout, sys.stderr, builtins.input, sys.argv)",
"    sys.stdout = sys.stderr = out",
"    builtins.input = _input",
"    sys.argv = list(argv)",
"    linecache.cache[filename] = (len(code), None, [l + '\\n' for l in code.split('\\n')], filename)",
"    g = {'__name__': '__main__', '__file__': filename, '__builtins__': builtins}",
"    err = False",
"    try:",
"        exec(compile(code, filename, 'exec'), g)",
"    except SystemExit as e:",
"        if e.code not in (None, 0):",
"            out.write(str(e.code) + '\\n')",
"    except BaseException as e:",
"        err = True",
"        te = traceback.TracebackException.from_exception(e)",
"        te.stack = traceback.StackSummary.from_list([f for f in te.stack if f.filename == filename or f.filename.startswith(WORK)])",
"        if isinstance(e, RecursionError):",
"            te.stack = traceback.StackSummary.from_list(list(te.stack)[:3])",
"        out.write(''.join(te.format()))",
"    finally:",
"        sys.stdout, sys.stderr, builtins.input, sys.argv = saved",
"    return out.getvalue(), err",
].join('\n');

var pyPromise = null;
function loadScript(src){ return new Promise(function(res, rej){ var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function(){ rej(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }
function getPy(){
  if (!pyPromise) {
    pyPromise = loadScript(window.PYODIDE_URL + 'pyodide.js').then(function(){
      return loadPyodide({ indexURL: window.PYODIDE_URL });
    }).then(function(py){ return py.runPythonAsync(PRELUDE).then(function(){ return py; }); });
    pyPromise.catch(function(){ pyPromise = null; });
  }
  return pyPromise;
}
var queue = Promise.resolve();

document.querySelectorAll('details.try[data-run]').forEach(function(box){
  var cfg = JSON.parse(box.dataset.run);
  var ed = box.querySelector('.editor'), inbox = box.querySelector('.inbox'), out = box.querySelector('.result');
  var run = box.querySelector('.run'), reset = box.querySelector('.reset'), status = box.querySelector('.status');
  box.addEventListener('toggle', function(){ if (box.open) getPy().catch(function(){}); });
  reset.addEventListener('click', function(){ ed.value = ed.dataset.orig; status.textContent = 'Code reset.'; });
  run.addEventListener('click', function(){
    run.disabled = true; status.textContent = 'Loading Python…';
    queue = queue.then(function(){
      return getPy().then(function(py){
        status.textContent = 'Running…';
        return new Promise(function(r){ setTimeout(r, 20); }).then(function(){
          var inputs = inbox ? inbox.value.replace(/\r/g, '').split('\n') : [];
          if (inbox && inputs.length && inputs[inputs.length - 1] === '') inputs.pop();
          py.globals.get('_reset')(py.toPy(cfg.files));
          var t0 = performance.now();
          var res = py.globals.get('_run')(ed.value, cfg.file, py.toPy(inputs), py.toPy(cfg.argv)).toJs();
          var text = res[0], err = res[1];
          out.hidden = false; out.textContent = text === '' ? '(no output)' : text;
          out.classList.toggle('haserr', !!err);
          status.textContent = (err ? 'Finished with an error' : 'Finished') + ' in ' + Math.max(1, Math.round(performance.now() - t0)) + ' ms.';
        });
      }).catch(function(e){
        out.hidden = false; out.textContent = String(e && e.message || e);
        status.textContent = 'Python could not be loaded. Check your internet connection and try again.';
      }).then(function(){ run.disabled = false; });
    });
  });
});
})();
