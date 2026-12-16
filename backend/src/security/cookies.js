export function parseCookies(header) {
  const resultado = {};
  if (typeof header !== 'string' || header.length === 0) return resultado;
  for (const parte of header.split(';')) {
    const indice = parte.indexOf('=');
    if (indice < 1) continue;
    const nome = parte.slice(0, indice).trim();
    const valor = parte.slice(indice + 1).trim();
    if (nome) resultado[nome] = valor;
  }
  return resultado;
}

export function cookieOptions(config) {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookie.secure,
    path: config.cookie.path,
    maxAge: config.cookie.maxAgeMs,
  };
}

export function clearOptions(config) {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookie.secure,
    path: config.cookie.path,
  };
}
