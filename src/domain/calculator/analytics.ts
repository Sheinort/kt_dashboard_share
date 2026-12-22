export function formatProbability(probability: number): string {
  if (probability > 0 && probability * 100 < 0.01) return '<0.01%';
  return `${(probability * 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}%`;
}

export function formatExpected(value: number): string {
  return value.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}
