export function scrub(text: string, secrets: string[]): string {
  let result = text;

  // Filter out empty or too short secrets to avoid over-redacting
  const sortedSecrets = [...new Set(secrets.filter((s) => s && s.length >= 4))].sort(
    (a, b) => b.length - a.length,
  );

  for (const secret of sortedSecrets) {
    result = result.split(secret).join('[REDACTED]');
  }

  // GitHub tokens (both htpasswd and fine-grained)
  result = result.replace(/ghp_[a-zA-Z0-9]{24,}/g, '[REDACTED]');
  result = result.replace(/github_pat_[A-Za-z0-9_]{80,}/g, '[REDACTED]');

  // SonarQube tokens (htpasswd and fine-grained)
  result = result.replace(/sq[up]_[a-f0-9]{24,}/g, '[REDACTED]');

  // Bearer headers
  result = result.replace(/Bearer\s+[a-zA-Z0-9._\-\/+/=]+/g, 'Bearer [REDACTED]');

  return result;
}
