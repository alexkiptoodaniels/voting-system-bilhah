(function () {
  'use strict';

  var client = null;
  var configPromise = null;

  function loadSupabaseLibrary() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      script.onload = resolve;
      script.onerror = function () {
        reject(new Error('Could not load the Supabase client. Check your internet connection.'));
      };
      document.head.appendChild(script);
    });
  }

  function loadConfig() {
    if (!configPromise) {
      configPromise = fetch('/api/config', { headers: { Accept: 'application/json' } })
        .then(function (response) {
          if (!response.ok) throw new Error('Supabase configuration is unavailable.');
          return response.json();
        })
        .then(function (config) {
          if (!config.url || !config.anonKey) throw new Error('Supabase configuration is incomplete.');
          return config;
        });
    }
    return configPromise;
  }

  async function init() {
    if (client) return client;
    await loadSupabaseLibrary();
    var config = await loadConfig();
    client = window.supabase.createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    return client;
  }

  function requireClient() {
    if (!client) throw new Error('Authentication has not been initialized.');
    return client;
  }

  async function lookupIdentifier(identifier) {
    var db = requireClient();
    var response = await db.rpc('lookup_login_identifier', {
      p_identifier: identifier.trim()
    });
    if (response.error) throw response.error;
    if (!response.data || !response.data.email) {
      throw new Error('Invalid student ID, username, or email.');
    }
    return response.data;
  }

  async function signIn(identifier, password) {
    var lookup = await lookupIdentifier(identifier);
    var db = requireClient();
    var response = await db.auth.signInWithPassword({
      email: lookup.email,
      password: password
    });
    if (response.error) throw response.error;
    var profile = await getProfile(response.data.user.id);
    if (!profile || profile.role !== lookup.role) {
      throw new Error('Your account profile is unavailable.');
    }
    return { session: response.data.session, profile: profile };
  }

  async function getProfile(userId) {
    var db = requireClient();
    var id = userId;
    if (!id) {
      var sessionResponse = await db.auth.getSession();
      if (sessionResponse.error) throw sessionResponse.error;
      id = sessionResponse.data.session && sessionResponse.data.session.user.id;
    }
    if (!id) return null;
    var response = await db.from('profiles').select('*').eq('id', id).maybeSingle();
    if (response.error) throw response.error;
    return response.data;
  }

  async function getSession() {
    var db = requireClient();
    var response = await db.auth.getSession();
    if (response.error) throw response.error;
    if (!response.data.session) return null;
    var profile = await getProfile(response.data.session.user.id);
    return profile ? { session: response.data.session, profile: profile } : null;
  }

  async function signOut() {
    var db = requireClient();
    var response = await db.auth.signOut();
    if (response.error) throw response.error;
  }

  async function updatePassword(password) {
    var db = requireClient();
    var response = await db.auth.updateUser({ password: password });
    if (response.error) throw response.error;
  }

  async function completePasswordReset() {
    var db = requireClient();
    var response = await db.rpc('complete_password_reset');
    if (response.error) throw response.error;
  }

  async function acceptPrivacyPolicy() {
    var db = requireClient();
    var response = await db.rpc('accept_privacy_policy');
    if (response.error) throw response.error;
    var sessionResponse = await db.auth.getSession();
    if (sessionResponse.error) throw sessionResponse.error;
    var user = sessionResponse.data.session && sessionResponse.data.session.user;
    return user ? getProfile(user.id) : null;
  }

  window.NovaAuth = {
    init: init,
    supabase: function () { return requireClient(); },
    signIn: signIn,
    getSession: getSession,
    getProfile: getProfile,
    signOut: signOut,
    updatePassword: updatePassword,
    completePasswordReset: completePasswordReset,
    acceptPrivacyPolicy: acceptPrivacyPolicy
  };
})();
