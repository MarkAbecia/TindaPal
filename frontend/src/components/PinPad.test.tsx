import { fireEvent, render, screen } from '@testing-library/react-native';

import { PinPad } from './PinPad';

async function tap(...keys: string[]) {
  for (const k of keys) await fireEvent.press(screen.getByTestId(`pin-${k}`));
}

async function setup(busy = false) {
  const onSubmit = jest.fn();
  await render(<PinPad onSubmit={onSubmit} busy={busy} />);
  return onSubmit;
}

describe('PinPad', () => {
  it('submits only once 4 digits are entered', async () => {
    const onSubmit = await setup();
    await tap('1', '2', '3', 'ok');
    expect(onSubmit).not.toHaveBeenCalled();
    await tap('4', 'ok');
    expect(onSubmit).toHaveBeenCalledWith('1234');
  });

  it('caps the PIN at 6 digits', async () => {
    const onSubmit = await setup();
    await tap('1', '2', '3', '4', '5', '6', '7', '8', 'ok');
    expect(onSubmit).toHaveBeenCalledWith('123456');
  });

  it('deletes the last digit', async () => {
    const onSubmit = await setup();
    await tap('1', '2', '3', '4', '5', 'del', 'ok');
    expect(onSubmit).toHaveBeenCalledWith('1234');
  });

  it('does not submit while busy', async () => {
    const onSubmit = await setup(true);
    await tap('1', '2', '3', '4', 'ok');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
