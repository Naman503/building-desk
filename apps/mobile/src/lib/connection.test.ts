import { connectionQuality, SLOW_MS, savingData } from './connection';

const wifi = { isConnected: true, isInternetReachable: true, type: 'wifi' } as const;
const cellular = (generation: string) =>
  ({
    isConnected: true,
    isInternetReachable: true,
    type: 'cellular',
    details: { cellularGeneration: generation },
  }) as const;

describe('connectionQuality', () => {
  it('is offline when the phone has no connection or no internet', () => {
    expect(connectionQuality({ ...wifi, isConnected: false }, [])).toBe('offline');
    expect(connectionQuality({ ...wifi, isInternetReachable: false }, [])).toBe('offline');
  });

  it('trusts the phone when it says the network is 2G or 3G', () => {
    expect(connectionQuality(cellular('3g'), [])).toBe('slow');
    expect(connectionQuality(cellular('2g'), [80, 90, 100])).toBe('slow');
    expect(connectionQuality(cellular('5g'), [])).toBe('good');
  });

  it('turns slow when the server keeps answering slowly, not after one slow answer', () => {
    const slow = SLOW_MS + 500;
    expect(connectionQuality(wifi, [slow])).toBe('good');
    expect(connectionQuality(wifi, [200, slow, slow, slow])).toBe('slow');
    expect(connectionQuality(wifi, [200, 300, slow, 250])).toBe('good');
  });

  it('works before the phone has reported anything', () => {
    expect(connectionQuality(null, [])).toBe('good');
  });
});

describe('savingData', () => {
  it('follows the connection in auto, and the tenant otherwise', () => {
    expect(savingData('auto', 'slow')).toBe(true);
    expect(savingData('auto', 'offline')).toBe(true);
    expect(savingData('auto', 'good')).toBe(false);
    expect(savingData('on', 'good')).toBe(true);
    expect(savingData('off', 'slow')).toBe(false);
  });
});
