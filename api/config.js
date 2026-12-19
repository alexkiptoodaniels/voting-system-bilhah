module.exports = function handler(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'Method not allowed.' });
  }

  var url = process.env.SUPABASE_URL;
  var anonKey = process.env.SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return response.status(500).json({
      error: 'Supabase environment variables are not configured.'
    });
  }

  response.setHeader('Cache-Control', 'no-store');
  return response.status(200).json({ url: url, anonKey: anonKey });
};
