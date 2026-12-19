/* Nova Vote - Supabase-backed application */
(function () {
  'use strict';

  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }
  function db() { return window.NovaAuth.supabase(); }
  function fmt(timestamp) {
    return new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  }
  function toDateInput(timestamp) {
    var date = new Date(timestamp);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function toTimeInput(timestamp) {
    var date = new Date(timestamp);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(11, 16);
  }
  function fromDateTime(date, time) {
    if (!date || !time) return NaN;
    return new Date(date + 'T' + time).getTime();
  }
  function toast(message, isError) {
    var element = $('.toast');
    if (!element) {
      element = document.createElement('div');
      element.className = 'toast';
      document.body.appendChild(element);
    }
    element.textContent = message;
    element.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(element.timer);
    element.timer = setTimeout(function () { element.className = 'toast'; }, 3200);
  }
  function notice(title, text, href, label) {
    return '<div class="card narrow notice"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' +
      (href ? '<a class="btn" href="' + href + '">' + esc(label) + '</a>' : '') + '</div>';
  }
  function throwSupabase(error) {
    if (error) throw error;
  }

  async function getElection() {
    var response = await db().from('election_settings').select('*').eq('id', true).maybeSingle();
    throwSupabase(response.error);
    return response.data;
  }
  async function getPositions() {
    var response = await db().from('positions').select('*').order('sort_order').order('name');
    throwSupabase(response.error);
    return response.data || [];
  }
  async function getCandidates() {
    var response = await db().from('candidates').select('*').order('name');
    throwSupabase(response.error);
    return response.data || [];
  }
  async function getVotes() {
    var response = await db().from('votes').select('*');
    throwSupabase(response.error);
    return response.data || [];
  }
  async function getProfiles() {
    var response = await db().from('profiles').select('*').order('name');
    throwSupabase(response.error);
    return response.data || [];
  }
  function electionStatus(election) {
    if (!election) return 'closed';
    var now = Date.now();
    if (now < new Date(election.start_at).getTime()) return 'upcoming';
    if (now > new Date(election.end_at).getTime()) return 'closed';
    return 'open';
  }

  async function buildNav() {
    var auth = await window.NovaAuth.getSession();
    var profile = auth && auth.profile;
    var page = document.body.getAttribute('data-page');
    function link(href, label, key, cls) {
      return '<li><a href="' + href + '" class="' + (cls || '') + (page === key ? ' active' : '') + '">' + label + '</a></li>';
    }
    function adminTab(tab, label) {
      var hashTab = location.hash.indexOf('#tab-') === 0 ? location.hash.slice(5) : 'overview';
      var active = page === 'admin' && hashTab === tab;
      var href = page === 'admin' ? '#tab-' + tab : 'admin.html#tab-' + tab;
      return '<li><a href="' + href + '" class="admin-tab' + (active ? ' active' : '') +
        '" data-admin-tab="' + tab + '">' + label + '</a></li>';
    }
    var primary = link('index.html', 'Home', 'home');
    var authLinks = '';
    if (profile && profile.role === 'admin') {
      primary += adminTab('overview', 'Overview') + adminTab('voters', 'Users') +
        adminTab('positions', 'Positions') + adminTab('candidates', 'Candidates') +
        adminTab('schedule', 'Schedule') + adminTab('security', 'Security');
      primary += link('results.html', 'Results', 'results');
      authLinks = '<li><span class="nav-user">Administrator</span></li><li><a href="#" id="logoutBtn">Sign out</a></li>';
    } else if (profile) {
      primary += link('vote.html', 'Vote', 'vote') + link('results.html', 'Results', 'results');
      authLinks = '<li><span class="nav-user">' + esc(profile.name) + '</span></li><li><a href="#" id="logoutBtn">Sign out</a></li>';
    } else {
      primary += link('results.html', 'Results', 'results');
      authLinks = link('login.html', 'Sign in', 'login') + '<li><span class="nav-user">Student access</span></li>';
    }
    var nav = $('#navbar');
    nav.className = 'navbar';
    nav.innerHTML = '<a class="brand" href="index.html"><span class="dot"></span>NOVA VOTE</a>' +
      '<button class="menu-toggle" id="menuToggle" aria-label="Menu">&#9776;</button>' +
      '<div class="nav-links" id="navLinks"><ul class="nav-primary">' + primary +
      '</ul><ul class="nav-auth">' + authLinks + '</ul></div>';
    $('#menuToggle').onclick = function () { $('#navLinks').classList.toggle('open'); };
    var logout = $('#logoutBtn');
    if (logout) {
      logout.onclick = async function (event) {
        event.preventDefault();
        await window.NovaAuth.signOut();
        location.href = 'index.html';
      };
    }
  }

  function buildFooter() {
    var footer = $('#footer');
    if (footer) footer.innerHTML = '&copy; ' + new Date().getFullYear() + ' Nova Vote &middot; Secure student elections';
  }

  async function pageHome() {
    try {
      var election = await getElection();
      var status = electionStatus(election);
      var label = { open: 'Voting is open', closed: 'Voting has closed', upcoming: 'Voting opens soon' }[status];
      var pill = $('#statusPill');
      pill.className = 'status-pill ' + status;
      pill.innerHTML = '<i></i>' + label;
      $('#electionDates').textContent = election ?
        fmt(election.start_at) + '  →  ' + fmt(election.end_at) : 'Schedule not configured';
    } catch (error) {
      toast(error.message || 'Could not load the election schedule.', true);
    }
  }

  function pageLogin() {
    var form = $('#loginForm');
    var pendingReset = false;
    var pendingLoginResult = null;
    var privacyPolicy = $('#privacyPolicy');
    var privacyForm = $('#privacyPolicyForm');

    function continueLogin(result) {
      if (result.profile.must_reset) {
        pendingReset = true;
        form.hidden = true;
        $('#passwordResetForm').hidden = false;
        $('#newStudentPassword').focus();
        return;
      }
      location.href = result.profile.role === 'admin' ? 'admin.html' : 'vote.html';
    }

    $('#togglePw').onclick = function () {
      form.password.type = form.password.type === 'password' ? 'text' : 'password';
      this.textContent = form.password.type === 'password' ? 'Show' : 'Hide';
    };
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var error = $('#formError');
      error.textContent = '';
      try {
        var result = await window.NovaAuth.signIn(form.identifier.value, form.password.value);
        if (!result.profile.privacy_accepted_at) {
          pendingLoginResult = result;
          privacyPolicy.hidden = false;
          $('#privacyConsent').focus();
          return;
        }
        continueLogin(result);
      } catch (err) {
        error.textContent = err.message || 'Login failed.';
      }
    });
    privacyForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var error = $('#privacyError');
      var acceptButton = $('#privacyAcceptBtn');
      error.textContent = '';
      acceptButton.disabled = true;
      try {
        var profile = await window.NovaAuth.acceptPrivacyPolicy();
        if (!profile || !profile.privacy_accepted_at) {
          throw new Error('Your privacy acceptance could not be saved.');
        }
        pendingLoginResult.profile = profile;
        privacyPolicy.hidden = true;
        continueLogin(pendingLoginResult);
      } catch (err) {
        error.textContent = err.message || 'Could not save your privacy acceptance.';
      } finally {
        acceptButton.disabled = false;
      }
    });
    $('#passwordResetForm').addEventListener('submit', async function (event) {
      event.preventDefault();
      var password = $('#newStudentPassword').value;
      var confirm = $('#confirmStudentPassword').value;
      var error = $('#resetError');
      error.textContent = '';
      if (!pendingReset) return;
      if (password.length < 8) return (error.textContent = 'Password must be at least 8 characters.');
      if (password !== confirm) return (error.textContent = 'Passwords do not match.');
      try {
        await window.NovaAuth.updatePassword(password);
        await window.NovaAuth.completePasswordReset();
        location.href = 'vote.html';
      } catch (err) {
        error.textContent = err.message || 'Could not update your password.';
      }
    });
  }

  async function pageVote() {
    var root = $('#ballot');
    try {
      var auth = await window.NovaAuth.getSession();
      if (!auth || auth.profile.role !== 'student') {
        root.innerHTML = notice('Login required', 'Please log in with your student account to vote.', 'login.html', 'Go to login');
        return;
      }
      var election = await getElection();
      var status = electionStatus(election);
      if (status !== 'open') {
        root.innerHTML = notice(status === 'upcoming' ? 'Voting has not started' : 'Voting has closed',
          status === 'upcoming' ? 'Voting opens on ' + fmt(election.start_at) + '.' :
            (election ? 'The election ended on ' + fmt(election.end_at) + '.' : 'No voting schedule is configured.'),
          'results.html', 'View results');
        return;
      }
      var positions = await getPositions();
      var candidates = await getCandidates();
      var votes = await getVotes();
      if (!positions.length) {
        root.innerHTML = notice('No positions yet', 'The administrator has not set up the ballot.');
        return;
      }
      var votedIds = {};
      votes.forEach(function (vote) { votedIds[vote.position_id] = true; });
      var pending = positions.filter(function (position) { return !votedIds[position.id]; });
      var html = '<form id="ballotForm">';
      positions.forEach(function (position) {
        var options = candidates.filter(function (candidate) { return candidate.position_id === position.id; });
        html += '<section class="card position-block"><h2>' + esc(position.name) + '</h2>';
        if (votedIds[position.id]) {
          html += '<p class="voted-note">Your vote for this position has been recorded.</p></section>';
          return;
        }
        if (!options.length) {
          html += '<p class="muted">No candidates for this position.</p></section>';
          return;
        }
        html += '<div class="candidates">';
        options.forEach(function (candidate) {
          html += '<label class="cand"><input type="radio" name="pos_' + position.id +
            '" value="' + candidate.id + '"><span class="box"><span class="avatar">' +
            esc(candidate.name.charAt(0).toUpperCase()) + '</span><span class="name">' +
            esc(candidate.name) + '</span><span class="manifesto">' +
            esc(candidate.manifesto || '') + '</span></span></label>';
        });
        html += '</div></section>';
      });
      if (pending.length) {
        html += '<div class="form-error" id="formError"></div><button class="btn block" type="submit">Submit my vote</button>';
      } else {
        html += '<div class="card notice"><h2>Thank you for voting!</h2><p>All your votes have been recorded securely.</p>' +
          '<a class="btn" href="results.html">View results</a></div>';
      }
      html += '</form>';
      root.innerHTML = html;

      $('#ballotForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        var picks = [];
        for (var i = 0; i < pending.length; i++) {
          var radio = this.querySelector('input[name="pos_' + pending[i].id + '"]:checked');
          if (!radio) {
            $('#formError').textContent = 'Please choose a candidate for "' + pending[i].name + '".';
            return;
          }
          picks.push({ position_id: pending[i].id, candidate_id: radio.value });
        }
        if (!confirm('Submit your vote? You cannot change it afterwards.')) return;
        try {
          var response = await db().rpc('cast_votes', { p_picks: picks });
          throwSupabase(response.error);
          toast('Your vote has been recorded.');
          pageVote();
        } catch (error) {
          $('#formError').textContent = error.message || 'Could not record your vote.';
        }
      });
    } catch (error) {
      root.innerHTML = notice('Unable to load ballot', error.message || 'Please try again later.');
    }
  }

  async function pageResults() {
    var root = $('#resultsRoot');
    try {
      var auth = await window.NovaAuth.getSession();
      var election = await getElection();
      var status = electionStatus(election);
      if (status !== 'closed' && !(auth && auth.profile.role === 'admin')) {
        root.innerHTML = notice('Results not available yet',
          'Results are published automatically once the election closes on ' + fmt(election.end_at) + '.',
          auth ? null : 'login.html', 'Login');
        return;
      }
      var response = await db().rpc('get_results');
      throwSupabase(response.error);
      var positions = response.data || [];
      if (!positions.length) {
        root.innerHTML = notice('No results', 'No positions have been created.');
        return;
      }
      var html = auth && auth.profile.role === 'admin' && status !== 'closed' ?
        '<p class="center muted" style="margin-bottom:18px">Live preview — visible to administrators only until the election closes.</p>' : '';
      html += '<div class="winner-grid">';
      positions.forEach(function (position) {
        var candidates = position.candidates || [];
        var total = candidates.reduce(function (sum, candidate) { return sum + candidate.votes; }, 0);
        var sorted = candidates.slice().sort(function (a, b) { return b.votes - a.votes; });
        var top = sorted[0];
        var tied = sorted.length > 1 && top && top.votes > 0 && top.votes === sorted[1].votes;
        var percent = total && top ? Math.round(top.votes / total * 100) : 0;
        html += '<article class="card winner-card"><div class="winner-card-top"><span class="winner-position">' +
          esc(position.name) + '</span><span class="winner-tag">' +
          (tied ? 'TIED' : top && top.votes > 0 ? 'WINNER' : 'NO VOTES') + '</span></div>';
        if (tied) {
          html += '<div class="winner-avatar">=</div><h2 class="winner-name">' +
            sorted.filter(function (c) { return c.votes === top.votes; }).map(function (c) { return esc(c.name); }).join(' & ') +
            '</h2><p class="muted">Tied for first place with ' + top.votes + ' votes each.</p>';
        } else if (top && top.votes > 0) {
          html += '<div class="winner-avatar">' + esc(top.name.charAt(0).toUpperCase()) +
            '</div><h2 class="winner-name">' + esc(top.name) + '</h2><p class="muted">' +
            esc(top.manifesto || 'Position winner') + '</p>';
        } else {
          html += '<div class="winner-avatar">—</div><h2 class="winner-name">Awaiting votes</h2>' +
            '<p class="muted">No candidate has received a vote yet.</p>';
        }
        html += '<div class="winner-stats"><div><strong>' + (top ? top.votes : 0) +
          '</strong><span>Votes</span></div><div><strong>' + percent +
          '%</strong><span>Of position votes</span></div></div><div class="winner-progress"><span style="width:' +
          percent + '%"></span></div></article>';
      });
      html += '</div>';
      root.innerHTML = html;
    } catch (error) {
      root.innerHTML = notice('Unable to load results', error.message || 'Please try again later.');
    }
  }

  async function adminApi(action, body) {
    var auth = await window.NovaAuth.getSession();
    if (!auth) throw new Error('Authentication required.');
    var response = await fetch('/api/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + auth.session.access_token
      },
      body: JSON.stringify(Object.assign({ action: action }, body || {}))
    });
    var data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Admin request failed.');
    return data;
  }

  async function pageAdmin() {
    var root = $('#adminRoot');
    try {
      var auth = await window.NovaAuth.getSession();
      if (!auth || auth.profile.role !== 'admin') {
        root.innerHTML = notice('Admins only', 'Please log in with the administrator account.', 'login.html', 'Admin login');
        return;
      }
      $('#adminContent').style.display = 'block';
      var selectedPositionId = '';
      var scheduleDirty = false;

      function showTab(tab) {
        var valid = ['overview', 'voters', 'positions', 'candidates', 'schedule', 'security'];
        if (valid.indexOf(tab) < 0) tab = 'overview';
        $$('.admin-tab').forEach(function (item) {
          item.classList.toggle('active', item.getAttribute('data-admin-tab') === tab);
        });
        $$('.tab-panel').forEach(function (panel) {
          panel.classList.toggle('active', panel.id === 'tab-' + tab);
        });
      }
      $$('.admin-tab').forEach(function (item) {
        item.onclick = function (event) {
          event.preventDefault();
          showTab(item.getAttribute('data-admin-tab'));
        };
      });
      showTab(location.hash.indexOf('#tab-') === 0 ? location.hash.slice(5) : 'overview');

      async function render() {
        var data = await Promise.all([getProfiles(), getPositions(), getCandidates(), getVotes(), getElection()]);
        var profiles = data[0], positions = data[1], candidates = data[2], votes = data[3], election = data[4];
        var studentProfiles = profiles.filter(function (profile) { return profile.role === 'student'; });
        $('#statVoters').textContent = studentProfiles.length;
        $('#statVoted').textContent = studentProfiles.filter(function (profile) {
          return votes.some(function (vote) { return vote.voter_id === profile.id; });
        }).length;
        $('#statTurnout').textContent = studentProfiles.length ?
          Math.round(studentProfiles.filter(function (profile) {
            return votes.some(function (vote) { return vote.voter_id === profile.id; });
          }).length / studentProfiles.length * 100) + '%' : '0%';
        $('#statPositions').textContent = positions.length;

        var seatSelect = $('#seatSelect');
        if (!positions.length) {
          seatSelect.innerHTML = '<option>No seats available</option>';
          $('#countingRows').innerHTML = '<p class="muted">Add an election seat to begin counting.</p>';
          $('#countingTotal').textContent = '0';
          $('#chartTotal').textContent = '0 votes counted';
          $('#seatChart').innerHTML = '<text x="360" y="150" text-anchor="middle" fill="#64748b">No election seats yet</text>';
        } else {
          if (!selectedPositionId || !positions.some(function (p) { return p.id === selectedPositionId; })) {
            selectedPositionId = positions[0].id;
          }
          seatSelect.innerHTML = positions.map(function (position) {
            return '<option value="' + position.id + '"' + (position.id === selectedPositionId ? ' selected' : '') +
              '>' + esc(position.name) + '</option>';
          }).join('');
          var position = positions.filter(function (p) { return p.id === selectedPositionId; })[0];
          var rows = candidates.filter(function (c) { return c.position_id === selectedPositionId; }).map(function (c) {
            return { candidate: c, count: votes.filter(function (v) {
              return v.position_id === selectedPositionId && v.candidate_id === c.id;
            }).length };
          });
          var total = votes.filter(function (v) { return v.position_id === selectedPositionId; }).length;
          $('#chartTitle').textContent = position.name + ' - candidate comparison';
          $('#chartTotal').textContent = total + (total === 1 ? ' vote counted' : ' votes counted');
          $('#chartStatus').textContent = 'Election status: ' + electionStatus(election);
          $('#countingRows').innerHTML = rows.length ? rows.map(function (row) {
            var percent = total ? Math.round(row.count / total * 100) : 0;
            return '<div class="counting-row"><span class="candidate-name">' + esc(row.candidate.name) +
              '</span><span class="candidate-votes">' + row.count + ' · ' + percent +
              '%</span><div class="counting-track"><span style="width:' + percent + '%"></span></div></div>';
          }).join('') : '<p class="muted">No candidates for this seat.</p>';
          $('#countingTotal').textContent = total;
          var max = Math.max.apply(null, rows.map(function (r) { return r.count; }).concat([4]));
          var svg = '<g fill="#64748b" font-size="12">';
          rows.forEach(function (row, index) {
            var slot = 650 / Math.max(rows.length, 1);
            var x = 58 + slot * (index + .5);
            var height = row.count / max * 220;
            svg += '<rect x="' + (x - 28) + '" y="' + (244 - height) + '" width="56" height="' +
              height + '" rx="8" fill="#84cc16"/><text x="' + x + '" y="' + (240 - height) +
              '" text-anchor="middle" fill="#365314" font-weight="700">' + row.count +
              '</text><text x="' + x + '" y="280" text-anchor="middle">' + esc(row.candidate.name.slice(0, 16)) +
              '</text>';
          });
          svg += '</g>';
          $('#seatChart').innerHTML = svg;
        }

        $('#votersBody').innerHTML = studentProfiles.length ? studentProfiles.map(function (profile) {
          var count = votes.filter(function (vote) { return vote.voter_id === profile.id; }).length;
          return '<tr><td>' + esc(profile.name) + '</td><td>' + esc(profile.student_id) +
            '</td><td>' + esc(profile.class_name || '-') + '</td><td>' + esc(profile.email) +
            '</td><td>' + (count ? '<span class="badge">Voted (' + count + ')</span>' : '<span class="muted">Not yet</span>') +
            '</td><td><button class="btn danger small" data-act="delUser" data-id="' + profile.id +
            '">Remove</button></td></tr>';
        }).join('') : '<tr><td colspan="6" class="empty">No registered voters yet.</td></tr>';

        $('#positionsBody').innerHTML = positions.length ? positions.map(function (position) {
          return '<tr><td>' + esc(position.name) + '</td><td>' +
            candidates.filter(function (c) { return c.position_id === position.id; }).length +
            '</td><td><button class="btn danger small" data-act="delPos" data-id="' + position.id +
            '">Delete</button></td></tr>';
        }).join('') : '<tr><td colspan="3" class="empty">No positions yet.</td></tr>';

        var candidateSelect = $('#candPosition');
        candidateSelect.innerHTML = positions.map(function (position) {
          return '<option value="' + position.id + '">' + esc(position.name) + '</option>';
        }).join('');
        if (candidateSelect.value) candidateSelect.value = candidateSelect.value;

        $('#candidatesBody').innerHTML = candidates.length ? candidates.map(function (candidate) {
          var position = positions.filter(function (p) { return p.id === candidate.position_id; })[0];
          return '<tr><td>' + esc(candidate.name) + '</td><td>' + esc(position ? position.name : '-') +
            '</td><td>' + esc(candidate.manifesto || '') +
            '</td><td><button class="btn danger small" data-act="delCand" data-id="' + candidate.id +
            '">Delete</button></td></tr>';
        }).join('') : '<tr><td colspan="4" class="empty">No candidates yet.</td></tr>';

        if (election && !scheduleDirty) {
          $('#startDate').value = toDateInput(election.start_at);
          $('#startClock').value = toTimeInput(election.start_at);
          $('#endDate').value = toDateInput(election.end_at);
          $('#endClock').value = toTimeInput(election.end_at);
        }
        $('#totalVotes').textContent = votes.length;
      }

      $('#seatSelect').onchange = function () { selectedPositionId = this.value; render(); };
      root.addEventListener('click', async function (event) {
        var close = event.target.closest('[data-close-voting]');
        if (close) {
          if (!confirm('Close voting immediately?')) return;
          var election = await getElection();
          if (!election) return toast('Configure the voting schedule first.', true);
          var now = Date.now();
          var response = await db().from('election_settings').update({
            start_at: new Date(Math.min(new Date(election.start_at).getTime(), now - 1000)).toISOString(),
            end_at: new Date(now - 1000).toISOString(),
            updated_at: new Date().toISOString()
          }).eq('id', true);
          throwSupabase(response.error);
          scheduleDirty = false;
          render();
          toast('Voting has been closed.');
          return;
        }
        var button = event.target.closest('[data-act]');
        if (!button) return;
        var action = button.getAttribute('data-act'), id = button.getAttribute('data-id');
        try {
          if (action === 'delUser' && confirm('Remove this voter?')) {
            await adminApi('deleteStudent', { userId: id });
          } else if (action === 'delPos' && confirm('Delete this position and its candidates/votes?')) {
            var posResponse = await db().from('positions').delete().eq('id', id);
            throwSupabase(posResponse.error);
          } else if (action === 'delCand' && confirm('Delete this candidate and their votes?')) {
            var candResponse = await db().from('candidates').delete().eq('id', id);
            throwSupabase(candResponse.error);
          } else return;
          render();
          toast('Updated.');
        } catch (error) {
          toast(error.message || 'Update failed.', true);
        }
      });

      $('#positionForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        var name = this.posName.value.trim();
        if (!name) return;
        try {
          var response = await db().from('positions').insert({ name: name });
          throwSupabase(response.error);
          this.reset(); render(); toast('Position added.');
        } catch (error) { toast(error.message || 'Could not add position.', true); }
      });

      $('#candidateForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        if (!this.candPosition.value) return toast('Create a position first.', true);
        try {
          var response = await db().from('candidates').insert({
            position_id: this.candPosition.value,
            name: this.candName.value.trim(),
            manifesto: this.candManifesto.value.trim()
          });
          throwSupabase(response.error);
          this.candName.value = ''; this.candManifesto.value = '';
          render(); toast('Candidate added.');
        } catch (error) { toast(error.message || 'Could not add candidate.', true); }
      });

      function validateStudent(name, studentId, email) {
        if (name.length < 3 || !/^[A-Z0-9\/\-]{3,20}$/.test(studentId) ||
          !/^\S+@\S+\.\S+$/.test(email)) return false;
        return true;
      }
      $('#manualUserForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        var student = {
          name: $('#manualName').value.trim(),
          studentId: $('#manualId').value.trim().toUpperCase(),
          className: $('#manualClass').value.trim(),
          email: $('#manualEmail').value.trim().toLowerCase()
        };
        if (!validateStudent(student.name, student.studentId, student.email)) {
          return toast('Enter valid student details.', true);
        }
        try {
          var result = await adminApi('createStudents', { students: [student] });
          if (!result.created) return toast('The student could not be created.', true);
          this.reset(); render(); toast('Student added.');
        } catch (error) { toast(error.message || 'Could not add student.', true); }
      });

      $('#studentImportForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        var file = $('#studentImport').files[0];
        if (!file) return toast('Choose an Excel or CSV file.', true);
        if (!window.XLSX) return toast('The spreadsheet reader could not load.', true);
        try {
          var workbook = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
          var rows = window.XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });
          var students = rows.map(function (row) {
            var entries = Object.keys(row);
            function value(names) {
              var wanted = names.map(function (n) { return n.toLowerCase().replace(/[^a-z0-9]/g, ''); });
              for (var i = 0; i < entries.length; i++) {
                if (wanted.indexOf(entries[i].toLowerCase().replace(/[^a-z0-9]/g, '')) >= 0) {
                  return String(row[entries[i]] || '').trim();
                }
              }
              return '';
            }
            return {
              name: value(['Name', 'Full Name']),
              studentId: value(['Student ID', 'StudentID', 'ID']).toUpperCase(),
              className: value(['Class', 'Class Name', 'Course']),
              email: value(['Email', 'Email Address']).toLowerCase()
            };
          }).filter(function (student) {
            return validateStudent(student.name, student.studentId, student.email);
          });
          var result = await adminApi('createStudents', { students: students });
          this.reset(); render();
          toast(result.created + ' student(s) imported' + (result.skipped ? ', ' + result.skipped + ' skipped.' : '.'));
        } catch (error) { toast(error.message || 'Could not read this spreadsheet.', true); }
      });

      $('#downloadTemplate').onclick = function () {
        if (!window.XLSX) return toast('The spreadsheet reader could not load.', true);
        var sheet = window.XLSX.utils.json_to_sheet([
          { Name: 'Example Student', 'Student ID': 'STU/2026/001', Class: 'Year 1', Email: 'student@example.com' }
        ]);
        var workbook = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(workbook, sheet, 'Students');
        window.XLSX.writeFile(workbook, 'nova-vote-student-template.xlsx');
      };
      $('#exportUsers').onclick = function () {
        if (!window.XLSX) return toast('The spreadsheet reader could not load.', true);
        getProfiles().then(function (profiles) {
          var rows = profiles.filter(function (p) { return p.role === 'student'; }).map(function (p) {
            return { Name: p.name, 'Student ID': p.student_id, Class: p.class_name, Email: p.email };
          });
          var sheet = window.XLSX.utils.json_to_sheet(rows);
          var workbook = window.XLSX.utils.book_new();
          window.XLSX.utils.book_append_sheet(workbook, sheet, 'Users');
          window.XLSX.writeFile(workbook, 'nova-vote-users.xlsx');
        });
      };

      $('#scheduleForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        var start = fromDateTime(this.startDate.value, this.startClock.value);
        var end = fromDateTime(this.endDate.value, this.endClock.value);
        if (isNaN(start) || isNaN(end)) return toast('Pick both dates.', true);
        if (end <= start) return toast('End must be after start.', true);
        try {
          var response = await db().from('election_settings').upsert({
            id: true, start_at: new Date(start).toISOString(), end_at: new Date(end).toISOString(),
            updated_at: new Date().toISOString()
          });
          throwSupabase(response.error);
          scheduleDirty = false; render(); toast('Schedule saved.');
        } catch (error) { toast(error.message || 'Could not save schedule.', true); }
      });
      ['startDate', 'startClock', 'endDate', 'endClock'].forEach(function (id) {
        $('#' + id).oninput = function () { scheduleDirty = true; };
      });

      $('#resetVotes').onclick = async function () {
        if (!confirm('Erase ALL votes and let every voter vote again?')) return;
        try {
          var response = await db().from('votes').delete().neq('id', '00000000-0000-0000-0000-000000000000');
          throwSupabase(response.error);
          render(); toast('All votes cleared.');
        } catch (error) { toast(error.message || 'Could not clear votes.', true); }
      };
      $('#passwordForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        if (this.newPassword.value.length < 8) return toast('Use at least 8 characters.', true);
        try {
          await window.NovaAuth.updatePassword(this.newPassword.value);
          this.reset(); toast('Admin password changed.');
        } catch (error) { toast(error.message || 'Could not update password.', true); }
      });

      await render();
      setInterval(render, 5000);
    } catch (error) {
      root.innerHTML = notice('Unable to load dashboard', error.message || 'Please try again later.');
    }
  }

  document.addEventListener('DOMContentLoaded', async function () {
    try {
      await window.NovaAuth.init();
      await buildNav();
      buildFooter();
      var page = document.body.getAttribute('data-page');
      var pages = { home: pageHome, login: pageLogin, vote: pageVote, results: pageResults, admin: pageAdmin };
      if (pages[page]) await pages[page]();
    } catch (error) {
      document.body.innerHTML = '<main><div class="card narrow notice"><h2>Configuration error</h2><p>' +
        esc(error.message) + '</p></div></main>';
    }
  });
})();
