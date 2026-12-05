import { MessageCircle } from 'lucide-react';
import React from 'react';

interface VerificationCodeInputProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSendCode?: (() => void) | null;
  isSubmitting?: boolean;
  placeholder?: string;
  sendLabel?: string;
}

export default function VerificationCodeInput({
  value,
  onChange,
  onSendCode = null,
  isSubmitting = false,
  sendLabel = 'Send Code',
  placeholder = '123456'
}: VerificationCodeInputProps) {
  return (
    <label className="auth-modal__label">
      Verification Code
      <div className="auth-modal__code-row">
        <input
          type="text"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="auth-modal__input"
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          maxLength={6}
          required
        />
        {onSendCode && (
          <button
            type="button"
            className="auth-modal__ghost-button"
            onClick={onSendCode}
            disabled={isSubmitting}
          >
            <MessageCircle size={16} />
            {sendLabel}
          </button>
        )}
      </div>
    </label>
  );
}
