import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ContactIcon, isPhoneContact } from './ContactIcon';

describe('isPhoneContact', () => {
  it.each(['+38000000000', '0501234567', '+38 (050) 123-45-67'])(
    'should treat %s as a phone',
    (value) => {
      expect(isPhoneContact(value)).toBe(true);
    },
  );

  it.each(['@student_tg', 'user@example.com', 't.me/student'])(
    'should treat %s as not a phone',
    (value) => {
      expect(isPhoneContact(value)).toBe(false);
    },
  );
});

describe('ContactIcon', () => {
  it.each([
    { value: 'student@karazin.ua', expectedClass: 'lucide-mail' },
    { value: '+380671234567', expectedClass: 'lucide-phone' },
    { value: '@student_tg', expectedClass: 'lucide-send' },
  ])(
    'should render $expectedClass without hardcoded 12px size attributes for $value',
    ({ value, expectedClass }) => {
      const { container } = render(<ContactIcon value={value} />);
      const svg = container.querySelector('svg');

      expect(svg).toBeInTheDocument();
      expect(svg).toHaveClass(expectedClass);
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).not.toHaveAttribute('width', '12');
      expect(svg).not.toHaveAttribute('height', '12');
    },
  );
});
