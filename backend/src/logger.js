export function createLogger({ stream = process.stdout } = {}) {
  const write = (nivel, dados) => {
    const linha = JSON.stringify({ nivel, dataHora: new Date().toISOString(), ...dados });
    stream.write(`${linha}\n`);
  };
  return {
    info(dados) { write('info', dados); },
    error(dados) { write('error', dados); },
  };
}

export const silentLogger = {
  info() {},
  error() {},
};
