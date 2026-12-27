import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAppProvidersWrapper } from '@uni-hub/utils/test-utils';
import { ScheduleSubscribeDialog } from './ScheduleSubscribeDialog';

function renderDialog(
  props: Partial<ComponentProps<typeof ScheduleSubscribeDialog>> = {},
): ReturnType<typeof vi.fn> {
  const onClose = vi.fn();

  render(
    <ScheduleSubscribeDialog
      open
      feedUrl="https://example.com/feed"
      hasExistingToken={false}
      isCopied={false}
      isLoadingToken={false}
      isRotatingToken={false}
      error={null}
      onCopy={vi.fn()}
      onRetry={vi.fn()}
      onRotate={vi.fn()}
      onClose={onClose}
      {...props}
    />,
    { wrapper: createAppProvidersWrapper() },
  );

  return onClose;
}

describe('ScheduleSubscribeDialog', () => {
  it('stays open while a rotation is in flight, so the new link is not lost', async () => {
    const onClose = renderDialog({ isRotatingToken: true });

    await userEvent.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
  });

  it('can be closed while the first link is loading', async () => {
    const onClose = renderDialog({ isLoadingToken: true });

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('announces a copied link', () => {
    renderDialog({ isCopied: true });

    expect(screen.getByRole('status').textContent).not.toBe('');
  });
});
