import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dropdown } from './Dropdown';
import { DropdownOption } from './DropdownOption';
import type { DropdownTriggerProps } from './Dropdown.types';
import { noop } from '@core/utils/fn';

describe('UNA Dropdown Component', () => {
  it('should render only the trigger while closed', () => {
    render(
      <Dropdown
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            Open
          </button>
        )}
      >
        <div>Panel Content</div>
      </Dropdown>,
    );

    const trigger = screen.getByRole('button', { name: /open/i });

    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveAttribute('aria-controls');
    expect(screen.queryByText('Panel Content')).not.toBeInTheDocument();
  });

  it('should pass the closed state to the trigger', () => {
    let receivedProps: DropdownTriggerProps | undefined;
    let receivedIsOpen: boolean | undefined;

    render(
      <Dropdown
        renderTrigger={(triggerProps, isOpen) => {
          receivedProps = triggerProps;
          receivedIsOpen = isOpen;

          return (
            <button type="button" {...triggerProps}>
              Open
            </button>
          );
        }}
      >
        <div>Body</div>
      </Dropdown>,
    );

    expect(receivedIsOpen).toBe(false);
    expect(receivedProps?.['aria-expanded']).toBe(false);
  });

  it('should toggle panel and update aria-expanded on trigger click', async () => {
    const user = userEvent.setup();

    render(
      <Dropdown
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            Open Dropdown
          </button>
        )}
      >
        <div>Panel Content</div>
      </Dropdown>,
    );

    const trigger = screen.getByRole('button', { name: /open dropdown/i });

    expect(screen.queryByText('Panel Content')).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls');
    expect(screen.getByText('Panel Content')).toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Panel Content')).not.toBeInTheDocument();
  });

  it('should apply the custom className and full width modifier to the wrapper', () => {
    const { container } = render(
      <Dropdown
        className="custom-wrapper"
        isFullWidth
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            Open
          </button>
        )}
      >
        <div>Body</div>
      </Dropdown>,
    );

    const wrapper = container.firstElementChild;

    expect(wrapper).toHaveClass('custom-wrapper');
    expect(wrapper?.className).toContain('fullWidth');
  });

  it('should make the panel focusable with tabIndex -1 so label clicks inside dialogs do not blur out', async () => {
    const user = userEvent.setup();

    render(
      <div tabIndex={-1} data-testid="modal-container">
        <Dropdown
          renderTrigger={(triggerProps) => (
            <button type="button" {...triggerProps}>
              Tags
            </button>
          )}
        >
          <label>
            <input type="checkbox" />
            <span>IT</span>
          </label>
        </Dropdown>
      </div>,
    );

    const trigger = screen.getByRole('button', { name: 'Tags' });

    await user.click(trigger);

    const panelId = trigger.getAttribute('aria-controls');

    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId as string)).toHaveAttribute('tabindex', '-1');

    await user.click(screen.getByText('IT'));

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('checkbox', { name: 'IT' })).toBeChecked();
  });
});

describe('UNA DropdownOption Component', () => {
  it('should render a selected option with the check mark and icon', () => {
    render(
      <DropdownOption isSelected icon={<span data-testid="option-icon">I</span>} onSelect={noop}>
        English
      </DropdownOption>,
    );

    const option = screen.getByRole('button', { name: /english/i });

    expect(option).toBeInTheDocument();
    expect(option).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('option-icon')).toBeInTheDocument();
  });

  it('should render an unselected option without the check mark', () => {
    render(
      <DropdownOption isSelected={false} onSelect={noop}>
        Українська
      </DropdownOption>,
    );

    const option = screen.getByRole('button', { name: /українська/i });

    expect(option).toBeInTheDocument();
    expect(option).toHaveAttribute('aria-pressed', 'false');
  });

  it('should trigger onSelect when option is clicked', async () => {
    const handleSelect = vi.fn();
    const user = userEvent.setup();

    render(
      <DropdownOption isSelected={false} onSelect={handleSelect}>
        Option 1
      </DropdownOption>,
    );

    await user.click(screen.getByRole('button', { name: /option 1/i }));
    expect(handleSelect).toHaveBeenCalledTimes(1);
  });

  it('should forward tabIndex to button when provided', () => {
    render(
      <DropdownOption isSelected={false} tabIndex={-1} onSelect={noop}>
        Custom TabIndex
      </DropdownOption>,
    );

    const option = screen.getByRole('button', { name: /custom tabindex/i });

    expect(option).toHaveAttribute('tabIndex', '-1');
  });

  it('should keep tooltip visible while focused even after mouse leaves', () => {
    vi.useFakeTimers();

    try {
      render(
        <DropdownOption isSelected={false} tooltip="Synthwave neon theme" onSelect={noop}>
          Vice City Dark
        </DropdownOption>,
      );

      const option = screen.getByRole('button', { name: /vice city dark/i });

      fireEvent.focus(option);
      expect(screen.getByRole('tooltip')).toHaveTextContent('Synthwave neon theme');
      expect(option).toHaveAttribute('aria-describedby');

      fireEvent.mouseEnter(option);
      fireEvent.mouseLeave(option);
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      expect(option).toHaveAttribute('aria-describedby');

      fireEvent.blur(option);
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
      expect(option).not.toHaveAttribute('aria-describedby');
    } finally {
      vi.useRealTimers();
    }
  });

  it('should keep tooltip visible when pointer moves from option to tooltip', () => {
    vi.useFakeTimers();

    try {
      render(
        <DropdownOption isSelected={false} tooltip="Synthwave neon theme" onSelect={noop}>
          Vice City Dark
        </DropdownOption>,
      );

      const option = screen.getByRole('button', { name: /vice city dark/i });

      fireEvent.mouseEnter(option);
      const tooltip = screen.getByRole('tooltip');

      fireEvent.mouseLeave(option);
      act(() => {
        vi.advanceTimersByTime(50);
      });
      fireEvent.mouseEnter(tooltip);
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(screen.getByRole('tooltip')).toBeInTheDocument();

      fireEvent.mouseLeave(tooltip);
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
  it('should clamp top tooltip left position within viewport bounds', () => {
    const originalInnerWidth = window.innerWidth;

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 320,
    });

    try {
      render(
        <DropdownOption
          isSelected={false}
          tooltip="Very long theme description"
          onSelect={noop}
        >
          Jinx
        </DropdownOption>,
      );

      const option = screen.getByRole('button', { name: /theme/i });

      vi.spyOn(option, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        left: 200,
        right: 300,
        bottom: 132,
        width: 100,
        height: 32,
        x: 200,
        y: 100,
        toJSON: () => ({}),
      });

      const rectSpy = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          if (this.getAttribute('role') === 'tooltip') {
            return {
              top: 96,
              left: 200,
              right: 380,
              bottom: 120,
              width: 180,
              height: 24,
              x: 200,
              y: 96,
              toJSON: () => ({}),
            };
          }

          return {
            top: 100,
            left: 200,
            right: 300,
            bottom: 132,
            width: 100,
            height: 32,
            x: 200,
            y: 100,
            toJSON: () => ({}),
          };
        });

      fireEvent.mouseEnter(option);

      const tooltip = screen.getByRole('tooltip');

      expect(tooltip.style.left).toBe('128px');
      rectSpy.mockRestore();
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: originalInnerWidth,
      });
    }
  });

});
