import React from 'react';
import { Mail, Phone, Send } from 'lucide-react';
import { isEmailContact } from '@core/utils/contacts';

const PHONE_PATTERN = /^\+?[\d\s()-]{7,}$/;

export const isPhoneContact = (value: string): boolean => PHONE_PATTERN.test(value.trim());

interface ContactIconProps {
  readonly value: string;
}

function getContactIcon(value: string): React.ReactElement {
  if (isEmailContact(value)) {
    return <Mail aria-hidden="true" />;
  }

  if (isPhoneContact(value)) {
    return <Phone aria-hidden="true" />;
  }

  return <Send aria-hidden="true" />;
}

export const ContactIcon: React.FC<ContactIconProps> = ({ value }) => getContactIcon(value);
