export async function fetchDiscoveryAsync() {
  return {};
}

export async function refreshAsync() {
  return {
    accessToken: 'test-access-token',
    refreshToken: 'test-refresh-token',
    expiresIn: 3600,
  };
}
