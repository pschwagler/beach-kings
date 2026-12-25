import { act, renderHook, waitFor } from '@testing-library/react-native';
import { getItem, removeItem, setItem } from '@/utils/storage';
import { usePendingEmail } from '@/features/auth/usePendingEmail';

jest.mock('@/utils/storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const request = {
  email: 'court@example.com', intent: 'login' as const, key: 'a'.repeat(43), invite: 'test-handoff',
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getItem).mockResolvedValue(null);
});

it('restores the matching pending invite after a cold start and clears it on completion', async () => {
  const first = renderHook(usePendingEmail);
  act(() => first.result.current.remember(request));
  await waitFor(() => expect(setItem).toHaveBeenCalled());
  first.unmount();
  const [, raw] = jest.mocked(setItem).mock.calls[0];
  expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['email', 'expires', 'intent', 'invite', 'key']);
  jest.mocked(getItem).mockResolvedValue(raw);
  const second = renderHook(usePendingEmail);
  await waitFor(() => expect(second.result.current.pending).toMatchObject(request));
  act(() => second.result.current.remember(null));
  expect(second.result.current.pending).toBeNull();
  await waitFor(() => expect(removeItem).toHaveBeenCalled());
});

it('discards expired requests without restoring the email or invite', async () => {
  jest.mocked(getItem).mockResolvedValue(JSON.stringify({ ...request, expires: Date.now() - 1 }));
  const { result } = renderHook(usePendingEmail);
  await waitFor(() => expect(removeItem).toHaveBeenCalled());
  expect(result.current.pending).toBeNull();
});
