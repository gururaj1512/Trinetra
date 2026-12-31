import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Join class names; a later class replaces an earlier one that sets the same property. */
export const cn = (...values: ClassValue[]) => twMerge(clsx(values));
