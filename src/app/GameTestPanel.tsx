import React, { useEffect, useState } from 'react';
import type {
  AgentPlayOptions,
  AgentPlayObservation,
  AgentPlayReady,
  AgentPlayRequest,
  AgentPlayResponse,
  AntistaticLaunchResult,
  AntistaticStartMode,
} from '../runtime/antistatic-types';

export interface GameTestPanelProps {
  rootDir: string;
  gamePath: string | null;
  ready: AgentPlayReady | null;
  response: AgentPlayResponse | null;
  busy: boolean;
  error: string | null;
  onLaunchGame: () => Promise<AntistaticLaunchResult | null>;
  onStopGame: () => Promise<void>;
  onStartAgentPlay: (options: Omit<AgentPlayOptions, 'rootDir'>) => Promise<void>;
  onRequest: (request: AgentPlayRequest) => Promise<void>;
  onCaptureBatch: (frames: number[]) => Promise<string | null>;
  onStopAgentPlay: () => Promise<void>;
  onClose: () => void;
}

const startModes: AntistaticStartMode[] = ['press-start', 'main', 'versus', 'training', 'blank'];

const observationSummary = (observation: AgentPlayObservation | undefined) => {
  if (!observation) return null;
  return [
    ['scene', observation.scene ?? '-'],
    ['frame', observation.frame ?? '-'],
    ['scene frame', observation.sceneFrame ?? '-'],
    ['controllers', observation.controllers?.length ?? 0],
    ['players', observation.players?.length ?? 0],
    ['focus', observation.menu?.focusedId ?? '-'],
  ] as const;
};

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

export const GameTestPanel: React.FC<GameTestPanelProps> = ({
  rootDir,
  gamePath,
  ready,
  response,
  busy,
  error,
  onLaunchGame,
  onStopGame,
  onStartAgentPlay,
  onRequest,
  onCaptureBatch,
  onStopAgentPlay,
  onClose,
}) => {
  const [startMode, setStartMode] = useState<AntistaticStartMode>('press-start');
  const [compile, setCompile] = useState(true);
  const [render, setRender] = useState(false);
  const [softwareGl, setSoftwareGl] = useState(false);
  const [resolution, setResolution] = useState('1280x720');
  const [debugSetup, setDebugSetup] = useState(false);
  const [debugStage, setDebugStage] = useState('Ruins');
  const [debugCharacter, setDebugCharacter] = useState('Silicon');
  const [versusSetup, setVersusSetup] = useState(false);
  const [versusCharacter, setVersusCharacter] = useState('Silicon');
  const [versusOpponent, setVersusOpponent] = useState('Carbon');
  const [versusCpuLevel, setVersusCpuLevel] = useState(3);
  const [autoStartBattle, setAutoStartBattle] = useState(true);
  const [customRequest, setCustomRequest] = useState('{"command":"observe"}');
  const [targetFrame, setTargetFrame] = useState('60');
  const [waitScene, setWaitScene] = useState('battle');
  const [waitMaxFrames, setWaitMaxFrames] = useState('600');
  const [captureFrames, setCaptureFrames] = useState('0,1,2,4,8,16');
  const [captureStatus, setCaptureStatus] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [playerTarget, setPlayerTarget] = useState('0');
  const [playerDamage, setPlayerDamage] = useState('0');
  const [playerStocks, setPlayerStocks] = useState('3');
  const [playerX, setPlayerX] = useState('0');
  const [playerY, setPlayerY] = useState('0');
  const [playerAnimation, setPlayerAnimation] = useState('idle');
  const observation = response?.observation ?? ready?.observation;
  const summary = observationSummary(observation);
  const active = ready !== null;
  const screenshotsAvailable = ready?.capabilities?.screenshots === true;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const request = (value: AgentPlayRequest) => {
    setRequestError(null);
    void onRequest(value);
  };

  const sendCustomRequest = () => {
    try {
      const value = JSON.parse(customRequest) as AgentPlayRequest;
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        typeof value.command !== 'string'
      ) {
        throw new Error('Enter an object with a string command field.');
      }
      request(value);
    } catch (requestParseError) {
      setRequestError((requestParseError as Error).message);
    }
  };

  const stepToFrame = () => {
    const target = Number.parseInt(targetFrame, 10);
    const current = observation?.frame ?? 0;
    if (!Number.isSafeInteger(target) || target < current) {
      setRequestError(`Target frame must be an integer at least ${current}.`);
      return;
    }
    if (target === current) {
      request({ command: 'observe' });
      return;
    }
    request({ command: 'step', frames: target - current });
  };

  const waitForScene = () => {
    const scene = waitScene.trim();
    const maxFrames = Number.parseInt(waitMaxFrames, 10);
    if (!scene || !Number.isSafeInteger(maxFrames) || maxFrames < 1) {
      setRequestError('Enter a scene and a positive maximum frame count.');
      return;
    }
    request({ command: 'wait', until: { scene }, maxFrames });
  };

  const captureSequence = () => {
    const frames = [
      ...new Set(captureFrames.split(',').map((value) => Number.parseInt(value.trim(), 10))),
    ]
      .filter((frame) => Number.isSafeInteger(frame) && frame >= 0)
      .sort((a, b) => a - b);
    if (frames.length === 0) {
      setRequestError('Enter one or more non-negative capture frames.');
      return;
    }
    setRequestError(null);
    void onCaptureBatch(frames).then((path) => {
      if (path) setCaptureStatus(`Last capture: ${path}`);
    });
  };

  const playerNumberValue = () => {
    const value = Number.parseInt(playerTarget, 10);
    if (!Number.isSafeInteger(value) || value < 0) {
      setRequestError('Player number must be a non-negative integer.');
      return null;
    }
    return value;
  };

  const numberValue = (value: string, label: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      setRequestError(`${label} must be a finite number.`);
      return null;
    }
    return parsed;
  };

  const playerAction = (kind: 'set-animation' | 'set-damage' | 'set-position' | 'set-stocks') => {
    const playerNumber = playerNumberValue();
    if (playerNumber === null) return;
    if (kind === 'set-animation') {
      const animation = playerAnimation.trim();
      if (!animation) {
        setRequestError('Animation must not be empty.');
        return;
      }
      request({ command: 'player-action', action: { animation, kind, playerNumber } });
      return;
    }
    if (kind === 'set-position') {
      const x = numberValue(playerX, 'X');
      const y = numberValue(playerY, 'Y');
      if (x === null || y === null) return;
      request({ command: 'player-action', action: { kind, playerNumber, x, y } });
      return;
    }
    if (kind === 'set-damage') {
      const damage = numberValue(playerDamage, 'Damage');
      if (damage === null) return;
      request({ command: 'player-action', action: { damage, kind, playerNumber } });
      return;
    }
    const stocks = numberValue(playerStocks, 'Stocks');
    if (stocks === null || !Number.isSafeInteger(stocks)) {
      setRequestError('Stocks must be an integer.');
      return;
    }
    request({ command: 'player-action', action: { kind, playerNumber, stocks } });
  };

  const start = () => {
    void onStartAgentPlay({
      startMode: debugSetup ? 'training' : versusSetup ? 'versus' : startMode,
      compile,
      render,
      softwareGl,
      resolution,
      headlessMenu: debugSetup ? 'training-menu' : undefined,
      stage: debugSetup ? debugStage : undefined,
      character: debugSetup ? debugCharacter : versusSetup ? versusCharacter : undefined,
      versusCpus: versusSetup ? 1 : undefined,
      versusCpuLevel: versusSetup ? versusCpuLevel : undefined,
      versusCpuCharacter: versusSetup ? versusOpponent : undefined,
      autoStartBattle: versusSetup && autoStartBattle,
    });
  };

  return (
    <div className="gamePanelOverlay" role="presentation" onClick={onClose}>
      <section
        className="gamePanel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-panel-title"
        aria-busy={busy}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="gamePanelHeader">
          <div>
            <div className="gamePanelKicker">Antistatic / test console</div>
            <h1 id="game-panel-title">Game tools</h1>
          </div>
          <button
            className="iconBtn"
            onClick={onClose}
            title="Close game tools"
            aria-label="Close game tools"
          >
            x
          </button>
        </header>

        <div className="gamePanelBody">
          <div className="gamePanelPath" title={rootDir}>
            <span className="gamePanelDot" />
            <span>{rootDir || 'Open an Electron game directory first'}</span>
          </div>

          <section className="gamePanelSection">
            <div className="gamePanelSectionTitle">Windowed game</div>
            <p className="gamePanelHint">
              Launch a local installation or checkout. Source launches report Live Reload results.
            </p>
            <div className="gamePanelActions">
              <button
                className="btn primary"
                disabled={!rootDir || busy}
                onClick={() => void onLaunchGame()}
              >
                Launch game
              </button>
              <button
                className="btn ghost"
                disabled={!gamePath || busy}
                onClick={() => void onStopGame()}
              >
                Stop game
              </button>
            </div>
            {gamePath && <div className="gamePanelStatus">Running: {gamePath}</div>}
          </section>

          <section className="gamePanelSection gamePanelHeadless">
            <div className="gamePanelSectionTitle">Headless test session</div>
            <p className="gamePanelHint">
              Uses Antistatic's deterministic agent-play protocol for frame stepping, scripted
              input, observations, and screenshots.
            </p>
            {!active ? (
              <>
                <div className="gamePanelForm">
                  <label>
                    Start mode
                    <select
                      value={startMode}
                      onChange={(e) => setStartMode(e.target.value as AntistaticStartMode)}
                      disabled={debugSetup || versusSetup}
                    >
                      {startModes.map((mode) => (
                        <option key={mode} value={mode}>
                          {mode}
                        </option>
                      ))}
                    </select>
                  </label>
                  {debugSetup && (
                    <>
                      <label>
                        Debug stage
                        <input value={debugStage} onChange={(e) => setDebugStage(e.target.value)} />
                      </label>
                      <label>
                        Character
                        <input
                          value={debugCharacter}
                          onChange={(e) => setDebugCharacter(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  {versusSetup && (
                    <>
                      <label>
                        Player
                        <input
                          value={versusCharacter}
                          onChange={(e) => setVersusCharacter(e.target.value)}
                        />
                      </label>
                      <label>
                        CPU
                        <input
                          value={versusOpponent}
                          onChange={(e) => setVersusOpponent(e.target.value)}
                        />
                      </label>
                      <label>
                        CPU level
                        <input
                          type="number"
                          min={0}
                          max={6}
                          value={versusCpuLevel}
                          onChange={(e) =>
                            setVersusCpuLevel(Math.max(0, Math.min(6, Number(e.target.value) || 0)))
                          }
                        />
                      </label>
                    </>
                  )}
                  <label>
                    Resolution
                    <input
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                      disabled={!render && !softwareGl}
                    />
                  </label>
                </div>
                <div className="gamePanelChecks">
                  <label>
                    <input
                      type="checkbox"
                      checked={compile}
                      onChange={(e) => setCompile(e.target.checked)}
                    />{' '}
                    Compile TypeScript
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={render}
                      onChange={(e) => setRender(e.target.checked)}
                    />{' '}
                    Enable rendering
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={softwareGl}
                      onChange={(e) => setSoftwareGl(e.target.checked)}
                    />{' '}
                    Software GL
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={debugSetup}
                      onChange={(e) => {
                        setDebugSetup(e.target.checked);
                        if (e.target.checked) setVersusSetup(false);
                      }}
                    />{' '}
                    Debug setup
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={versusSetup}
                      onChange={(e) => {
                        setVersusSetup(e.target.checked);
                        if (e.target.checked) setDebugSetup(false);
                      }}
                    />{' '}
                    CPU versus
                  </label>
                  {versusSetup && (
                    <label>
                      <input
                        type="checkbox"
                        checked={autoStartBattle}
                        onChange={(e) => setAutoStartBattle(e.target.checked)}
                      />{' '}
                      Start battle
                    </label>
                  )}
                </div>
                {debugSetup && (
                  <div className="gamePanelPresetNote">
                    Starts training on the requested stage, attaches the character to port 0, and
                    opens the debug menu so the scene is ready for inspection.
                  </div>
                )}
                {versusSetup && (
                  <div className="gamePanelPresetNote">
                    Seeds the selected player and CPU through Antistatic&apos;s versus flow. Start
                    battle completes the normal character/stage transition before returning control.
                  </div>
                )}
                <button className="btn primary" disabled={!rootDir || busy} onClick={start}>
                  Start headless session
                </button>
              </>
            ) : (
              <div className="gamePanelActions">
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => request({ command: 'observe' })}
                >
                  Observe
                </button>
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => request({ command: 'add-controller', port: 0 })}
                >
                  Add keyboard
                </button>
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => request({ command: 'step', frames: 1 })}
                >
                  Step 1
                </button>
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => request({ command: 'step', frames: 60 })}
                >
                  Step 60
                </button>
                {ready.startMode === 'training' && (
                  <>
                    <button
                      className="btn ghost"
                      disabled={busy}
                      onClick={() =>
                        request({ command: 'act', port: 0, frames: 2, input: { start: 1 } })
                      }
                      title="Toggle the training debug menu"
                    >
                      Toggle menu
                    </button>
                    <button
                      className="btn ghost"
                      disabled={busy}
                      onClick={() =>
                        request({ command: 'act', port: 0, frames: 2, input: { dright: 1 } })
                      }
                      title="Save the current training state"
                    >
                      Save state
                    </button>
                    <button
                      className="btn ghost"
                      disabled={busy}
                      onClick={() =>
                        request({ command: 'act', port: 0, frames: 2, input: { dleft: 1 } })
                      }
                      title="Load the saved training state"
                    >
                      Load state
                    </button>
                    <button
                      className="btn ghost"
                      disabled={busy}
                      onClick={() =>
                        request({
                          command: 'act',
                          port: 0,
                          frames: 2,
                          input: { shield1: 1, dright: 1 },
                        })
                      }
                      title="Freeze or unfreeze training"
                    >
                      Freeze
                    </button>
                    <button
                      className="btn ghost"
                      disabled={busy}
                      onClick={() =>
                        request({
                          command: 'act',
                          port: 0,
                          frames: 2,
                          input: { shield1: 1, ddown: 1 },
                        })
                      }
                      title="Advance one frozen training frame"
                    >
                      Frame +
                    </button>
                  </>
                )}
                <button
                  className="btn ghost"
                  disabled={busy || !screenshotsAvailable}
                  onClick={() => request({ command: 'screenshot', name: 'animator-frame' })}
                  title={
                    screenshotsAvailable
                      ? 'Capture the current rendered frame'
                      : 'Start with rendering enabled'
                  }
                >
                  Screenshot
                </button>
                <button className="btn" disabled={busy} onClick={() => void onStopAgentPlay()}>
                  Stop session
                </button>
              </div>
            )}
            {active && summary && (
              <div className="gameObservationGrid">
                {summary.map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{String(value)}</strong>
                  </div>
                ))}
              </div>
            )}
            {active && (
              <div className="gamePlayerTools">
                <div className="gamePanelSectionTitle">Player state</div>
                <p className="gamePanelHint">
                  Set deterministic battle state without composing a raw protocol request.
                </p>
                <div className="gamePlayerCards">
                  {(observation?.players ?? []).map((player) => (
                    <div
                      className="gamePlayerCard"
                      key={`${player.playerNumber ?? 'unknown'}:${player.name ?? ''}`}
                    >
                      <div className="gamePlayerCardHead">
                        <strong>P{(player.playerNumber ?? 0) + 1}</strong>
                        <span>{player.name ?? 'unknown fighter'}</span>
                        <span className="gamePlayerAnimation">{player.animation ?? '—'}</span>
                      </div>
                      <div className="gamePlayerStats">
                        <span>
                          <small>damage</small>
                          <strong>{player.damage ?? '—'}</strong>
                        </span>
                        <span>
                          <small>stocks</small>
                          <strong>{player.stocks ?? '—'}</strong>
                        </span>
                        <span>
                          <small>position</small>
                          <strong>
                            {player.x ?? '—'}, {player.y ?? '—'}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ))}
                  {(observation?.players?.length ?? 0) === 0 && (
                    <div className="gamePlayerEmpty">No fighters in the current scene.</div>
                  )}
                </div>
                <div className="gamePlayerForm">
                  <label>
                    Player index
                    <input
                      type="number"
                      min={0}
                      title="Antistatic player numbers start at 0"
                      value={playerTarget}
                      onChange={(event) => setPlayerTarget(event.target.value)}
                    />
                  </label>
                  <label>
                    Damage
                    <input
                      type="number"
                      min={0}
                      value={playerDamage}
                      onChange={(event) => setPlayerDamage(event.target.value)}
                    />
                  </label>
                  <label>
                    Stocks
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={playerStocks}
                      onChange={(event) => setPlayerStocks(event.target.value)}
                    />
                  </label>
                  <label>
                    X
                    <input value={playerX} onChange={(event) => setPlayerX(event.target.value)} />
                  </label>
                  <label>
                    Y
                    <input value={playerY} onChange={(event) => setPlayerY(event.target.value)} />
                  </label>
                  <label>
                    Animation
                    <input
                      value={playerAnimation}
                      onChange={(event) => setPlayerAnimation(event.target.value)}
                    />
                  </label>
                </div>
                <div className="gamePlayerActions">
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => playerAction('set-damage')}
                  >
                    Set damage
                  </button>
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => playerAction('set-stocks')}
                  >
                    Set stocks
                  </button>
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => playerAction('set-position')}
                  >
                    Set position
                  </button>
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => playerAction('set-animation')}
                  >
                    Set animation
                  </button>
                </div>
              </div>
            )}
            {active && (
              <div className="gameNavigation">
                <div className="gamePanelSectionTitle">Frame navigation</div>
                <div className="gameInlineForm">
                  <label>
                    Step to frame
                    <input
                      type="number"
                      min={observation?.frame ?? 0}
                      value={targetFrame}
                      onChange={(e) => setTargetFrame(e.target.value)}
                    />
                  </label>
                  <button className="btn ghost" disabled={busy} onClick={stepToFrame}>
                    Advance
                  </button>
                  <label>
                    Wait for scene
                    <input value={waitScene} onChange={(e) => setWaitScene(e.target.value)} />
                  </label>
                  <label>
                    Max frames
                    <input
                      type="number"
                      min={1}
                      value={waitMaxFrames}
                      onChange={(e) => setWaitMaxFrames(e.target.value)}
                    />
                  </label>
                  <button className="btn ghost" disabled={busy} onClick={waitForScene}>
                    Wait
                  </button>
                </div>
              </div>
            )}
            {active && screenshotsAvailable && (
              <div className="gameNavigation gameCaptureSequence">
                <div className="gamePanelSectionTitle">Capture sequence</div>
                <div className="gameInlineForm">
                  <label>
                    Absolute frames from current
                    <input
                      value={captureFrames}
                      onChange={(e) => setCaptureFrames(e.target.value)}
                    />
                  </label>
                  <button className="btn ghost" disabled={busy} onClick={captureSequence}>
                    Capture frames
                  </button>
                </div>
                {captureStatus && <div className="gamePanelStatus">{captureStatus}</div>}
              </div>
            )}
            {active && (
              <div className="gameQuickActions">
                <span>Quick input</span>
                <button
                  className="miniAction"
                  disabled={busy}
                  onClick={() => request({ command: 'act', port: 0, input: { attack: 1 } })}
                >
                  A
                </button>
                <button
                  className="miniAction"
                  disabled={busy}
                  onClick={() => request({ command: 'act', port: 0, input: { start: 1 } })}
                >
                  Start
                </button>
                <button
                  className="miniAction"
                  disabled={busy}
                  onClick={() => request({ command: 'act', port: 0, input: { hmove: -1 } })}
                >
                  Left
                </button>
                <button
                  className="miniAction"
                  disabled={busy}
                  onClick={() => request({ command: 'act', port: 0, input: { hmove: 1 } })}
                >
                  Right
                </button>
                <button
                  className="miniAction"
                  disabled={busy}
                  onClick={() => request({ command: 'act', port: 0, input: { shield1: 1 } })}
                >
                  Shield
                </button>
              </div>
            )}
            {active && (
              <div className="gameRequestBox">
                <label htmlFor="game-request">Protocol request</label>
                <textarea
                  id="game-request"
                  value={customRequest}
                  onChange={(e) => setCustomRequest(e.target.value)}
                  spellCheck={false}
                />
                <button className="btn ghost" disabled={busy} onClick={sendCustomRequest}>
                  Send JSON request
                </button>
              </div>
            )}
          </section>

          {(error || requestError) && <div className="gamePanelError">{error || requestError}</div>}
          {(response || ready) && (
            <pre className="gamePanelOutput">{pretty(response ?? ready)}</pre>
          )}
        </div>
      </section>
    </div>
  );
};
