var statusElement = document.getElementById('status');
var progressElement = document.getElementById('progress');

// "byeol.html?args=--version" runs byeol once with those arguments and hands
// the output to the parent page. It leaves the user's code in sessionStorage.
var urlArgs = new URLSearchParams(location.search).get('args');
var code = null;
var args;
if (urlArgs) {
    args = urlArgs.split(' ').filter(function(a) { return a; });
} else {
    // Initialize arguments from sessionStorage before byeol.js loads
    code = sessionStorage.getItem('byeol_code');
    var verbose = sessionStorage.getItem('byeol_verbose') === 'true';
    args = code ? (verbose ? ["--show-structure", "-v", "-s", code] : ["-s", code]) : [];

    // Clear sessionStorage after reading
    if (code) {
        sessionStorage.removeItem('byeol_code');
        sessionStorage.removeItem('byeol_verbose');
    }
}

var printed = [];
var reported = false;
function reportToParent(failed) {
  if (!urlArgs || reported || window.parent === window) return;
  reported = true;
  window.parent.postMessage({
    type: 'byeol-output', args: urlArgs, failed: !!failed, text: printed.join('\n').trim()
  }, location.origin);
}

var Module = {
  arguments: args,  // This will be used by byeol.js to set arguments_
  preRun: [],
  postRun: [function() { reportToParent(false); }],
  onExit: function() { reportToParent(false); },
  onAbort: function() { reportToParent(true); },
  print: (function() {
    var element = document.getElementById('output');
    if (element) element.value = ''; // clear browser cache
    return function(text) {
      if (arguments.length > 1) text = Array.prototype.slice.call(arguments).join(' ');
      printed.push(text);
      if (element) {
        element.value += text + "\n";
        element.scrollTop = element.scrollHeight; // focus on bottom
      }
    };
  })(),
  setStatus: function(text) {
    if (!Module.setStatus.last) Module.setStatus.last = { time: Date.now(), text: '' };
    if (text === Module.setStatus.last.text) return;
    var m = text.match(/([^(]+)\((\d+(\.\d+)?)\/(\d+)\)/);
    var now = Date.now();
    if (m && now - Module.setStatus.last.time < 30) return; // if this is a progress update, skip it if too soon
    Module.setStatus.last.time = now;
    Module.setStatus.last.text = text;
    if (m) {
      text = m[1];
      progressElement.value = parseInt(m[2])*100;
      progressElement.max = parseInt(m[4])*100;
      progressElement.hidden = false;
    } else {
      progressElement.value = null;
      progressElement.max = null;
      progressElement.hidden = true;
    }
    statusElement.innerHTML = text;
  },
  totalDependencies: 0,
  monitorRunDependencies: function(left) {
    this.totalDependencies = Math.max(this.totalDependencies, left);
    Module.setStatus(left ? 'Preparing... (' + (this.totalDependencies-left) + '/' + this.totalDependencies + ')' : 'All downloads complete.');
  }
};
Module.setStatus('click to run');

// Show output area if we have code to run
if (code) {
    var playbt = document.getElementById('playbt');
    var output = document.getElementById('output');
    if (output) output.style.display = 'block';
    if (playbt) playbt.style.display = 'none';
}

window.onerror = function(event) {
  reportToParent(true);
  // TODO: do not warn on ok events like simulating an infinite loop or exitStatus
  Module.setStatus('Exception thrown, see JavaScript console');
  Module.setStatus = function(text) {
    if (text) console.error('[post-exception status] ' + text);
  };
};