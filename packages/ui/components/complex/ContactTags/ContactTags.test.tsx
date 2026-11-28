import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ContactTags } from './ContactTags';

describe('ContactTags', () => {
  it.each([undefined, '', '   '])(
    'should omit an empty or undefined alternative contact %j',
    (alternativeContact) => {
      render(
        <ContactTags
          email="profile@example.com"
          alternativeContact={alternativeContact}
          emailLabel="Email"
          alternativeContactLabel="Alternative contact"
        />,
      );

      expect(screen.getByTitle('Email')).toHaveTextContent('profile@example.com');
      expect(screen.queryByTitle('Alternative contact')).not.toBeInTheDocument();
    },
  );

  it('should show both contacts with localized labels', () => {
    render(
      <ContactTags
        email="profile@example.com"
        alternativeContact="  @student_dev  "
        emailLabel="Пошта"
        alternativeContactLabel="Інший контакт"
      />,
    );

    expect(screen.getByTitle('Пошта')).toHaveTextContent('profile@example.com');
    expect(screen.getByTitle('Інший контакт')).toHaveTextContent('@student_dev');
  });

  it('should escape untrusted contact text', () => {
    const contact = '<img src=x onerror=alert(1)>';
    const { container } = render(
      <ContactTags
        alternativeContact={contact}
        emailLabel="Email"
        alternativeContactLabel="Alternative contact"
      />,
    );

    expect(screen.getByTitle('Alternative contact')).toHaveTextContent(contact);
    expect(container.querySelector('img')).toBeNull();
  });

  it('should render email alternative contact text', () => {
    render(
      <ContactTags
        email="profile@karazin.ua"
        alternativeContact="personal@gmail.com"
        emailLabel="Email"
        alternativeContactLabel="Alternative contact"
      />,
    );

    expect(screen.getByTitle('Alternative contact')).toHaveTextContent('personal@gmail.com');
  });

  it('should render contact text wrapped in a span for vertical alignment', () => {
    render(
      <ContactTags
        email="student@karazin.ua"
        alternativeContact="+380671234567"
        emailLabel="Пошта"
        alternativeContactLabel="Телефон"
      />,
    );

    const emailTag = screen.getByTitle('Пошта');
    const contactTag = screen.getByTitle('Телефон');

    const emailSpan = emailTag.querySelector('span');
    const contactSpan = contactTag.querySelector('span');
    const emailIcon = emailTag.querySelector('svg');
    const contactIcon = contactTag.querySelector('svg');

    expect(emailSpan).toBeInTheDocument();
    expect(emailSpan).toHaveTextContent('student@karazin.ua');
    expect(contactSpan).toBeInTheDocument();
    expect(contactSpan).toHaveTextContent('+380671234567');
    expect(emailIcon).toHaveAttribute('aria-hidden', 'true');
    expect(contactIcon).toHaveAttribute('aria-hidden', 'true');
    expect(emailIcon).not.toHaveAttribute('width', '12');
    expect(emailIcon).not.toHaveAttribute('height', '12');
    expect(contactIcon).not.toHaveAttribute('width', '12');
    expect(contactIcon).not.toHaveAttribute('height', '12');
  });
});
