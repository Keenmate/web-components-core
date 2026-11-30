import { afterEach, describe, expect, it } from 'vitest';
import { BlissElement } from '../element/bliss-element.js';
import { createLoggers } from '../logging/create-loggers.js';
import { registerComponent } from '../global/register-component.js';
import { captureConsole, cleanup, mount, resetPageState, uniqueTag } from './index.js';

afterEach(() => {
  cleanup();
  resetPageState();
});

describe('captureConsole', () => {
  it('captures + silences direct console calls as readable lines; cleanup() restores', () => {
    const original = console.warn;
    const log = captureConsole(['warn', 'error']);
    expect(console.warn).not.toBe(original);
    console.warn('%c[NS:INIT]%c #x', 'color:red', 'color:grey', 'hello', { detail: 1 });
    console.error(new Error('bad'), 'more');
    console.warn('plain', 2);
    expect(log.lines()).toEqual(['[NS:INIT] #x hello', 'bad', 'plain']);
    expect(log.lines('error')).toEqual(['bad']);
    expect(log.records[0]!.args).toHaveLength(5);
    cleanup();
    expect(console.warn).toBe(original);
  });

  it("sees a TYPE logger created BEFORE the capture (bound console method) and its logger name", () => {
    const bundle = createLoggers(`CAPA${uniqueTag('n').replace(/\W/g, '')}`.toUpperCase());
    const log = captureConsole();
    bundle.loggers.INIT.warn('type line', { x: 1 });
    log.restore();
    const [record] = log.records;
    expect(record).toMatchObject({ level: 'warn', logger: `${bundle.namespace}:INIT`, instance: undefined });
    expect(log.lines()).toEqual([`[${bundle.namespace}:INIT] type line`]);
  });

  it('logger levels go to the sink; not-captured levels still print; restore re-binds the console', () => {
    const bundle = createLoggers('CAPB');
    bundle.setLogLevel('debug');
    const log = captureConsole(['debug']);
    bundle.loggers.DATA.debug('d');
    log.restore();
    expect(log.lines({ level: 'debug', logger: 'CAPB' })).toEqual(['[CAPB:DATA] d']);
    const after = captureConsole(['log']); // debug prints through console.log once restored
    bundle.loggers.DATA.debug('d2');
    expect(after.records.map((r) => [r.level, r.logger])).toEqual([['log', undefined]]);
    bundle.resetLogging();
  });

  it('sees instance loggers (an element with a registered logging bundle) and tells them apart', async () => {
    const tag = uniqueTag('cap-el');
    const logging = createLoggers('CAPC');
    class El extends BlissElement {
      say(): void {
        this.log.INIT!.warn('instance line');
      }
    }
    registerComponent(tag, El as unknown as CustomElementConstructor, { config: { name: 'x', version: '1' }, logging });
    const el = await mount<El>(tag, { attrs: { id: 'me' } });
    const log = captureConsole(['warn']);
    el.say();
    logging.loggers.INIT.warn('type line');
    expect(log.lines({ isInstance: true })).toEqual(['[CAPC:INIT] #me instance line']);
    expect(log.lines({ isInstance: false, logger: 'CAPC:INIT' })).toEqual(['[CAPC:INIT] type line']);
    expect(log.records[0]!.instance).toBe('#me');
  });

  it("captures core's own messages (an input rejection through the element logger)", async () => {
    const { toInt } = await import('../inputs/converters.js');
    const tag = uniqueTag('cap-core');
    class El extends BlissElement {
      protected static override inputs = [{ configKey: 'size', attribute: 'size', converter: toInt({ default: 1 }), on: 'update' as const }];
    }
    customElements.define(tag, El as unknown as CustomElementConstructor);
    const el = await mount(tag);
    const log = captureConsole(['warn']);
    el.setAttribute('size', 'abc');
    expect(log.lines().join('\n')).toMatch(/CORE:ELEMENT|size/);
    expect(log.records[0]!.logger).toBeDefined();
  });

  it('a nested capture takes over and hands back to the outer one', () => {
    const bundle = createLoggers('CAPD');
    const outer = captureConsole(['warn']);
    const inner = captureConsole(['warn']);
    bundle.loggers.UI.warn('one');
    inner.restore();
    bundle.loggers.UI.warn('two');
    expect(inner.lines()).toEqual(['[CAPD:UI] one']);
    expect(outer.lines()).toEqual(['[CAPD:UI] two']);
  });
});
