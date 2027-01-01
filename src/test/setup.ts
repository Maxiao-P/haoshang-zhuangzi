import { useToastStore } from '../stores/useToastStore';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
afterEach(() => {
  cleanup();
  useToastStore.setState({ items: [] });
});
