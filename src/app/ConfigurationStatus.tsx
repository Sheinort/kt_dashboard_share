import { useEffect, useState } from 'react';
import type { AppConfiguration } from '../domain/configuration';
import type { ConfigurationRepository } from '../repositories/configuration-repository';

type ConfigurationState =
  | { kind: 'loading' }
  | { kind: 'ready'; config: AppConfiguration }
  | { kind: 'error'; message: string };

export function ConfigurationStatus({ repository }: { repository: ConfigurationRepository }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ConfigurationState>({ kind: 'loading' });
  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    void repository.load().then(
      (config) => { if (active) setState({ kind: 'ready', config }); },
      (error: unknown) => {
        if (active) setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => { active = false; };
  }, [repository, attempt]);

  if (state.kind === 'loading') return <p className="configuration-status" role="status">Loading analytics settings…</p>;
  if (state.kind === 'error') return (
    <div className="notice notice--error configuration-error" role="alert">
      <div>
        <strong>Analytics settings need attention.</strong>
        <p>Best results are unavailable until the configuration is corrected. Match history remains available.</p>
        <pre>{state.message}</pre>
        <p>Set analytics.minimumSampleSize to a positive whole number in config.json, then reload.</p>
        <button type="button" onClick={() => setAttempt((value) => value + 1)}>Reload configuration</button>
      </div>
    </div>
  );
  const minimum = state.config.analytics.minimumSampleSize;
  return (
    <div className="configuration-status">
      <p>Best results require at least {minimum} {minimum === 1 ? 'game' : 'games'} per objective or primary category.</p>
      <button type="button" onClick={() => setAttempt((value) => value + 1)}>Reload configuration</button>
    </div>
  );
}
