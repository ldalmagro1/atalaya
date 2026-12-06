import type { ButtonHTMLAttributes } from 'react';
import { buttonClass, type ButtonVariant } from './buttonClass';

export type { ButtonVariant };

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Compacto para filas con varios botones; por defecto, el tamaño normal. */
  size?: 'default' | 'small' | 'medium';
}

export function Button({
  variant = 'primary',
  size = 'default',
  className = '',
  type = 'button',
  ...rest
}: ButtonProps) {
  return <button type={type} className={buttonClass(variant, className, size)} {...rest} />;
}
