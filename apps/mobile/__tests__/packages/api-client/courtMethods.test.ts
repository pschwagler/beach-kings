/**
 * Unit tests for the court check-in and review methods in api-client/methods.ts.
 *
 * Each test creates a minimal mock ApiClient (using jest.fn() on the relevant
 * HTTP verb), calls the method under test, and asserts:
 *   1. The correct URL was called.
 *   2. Any request body / params were forwarded correctly.
 *   3. The return value matches the mock response data.
 */

import { createApiMethods } from '../../../../../packages/api-client/src/methods';
import type { ApiClient } from '../../../../../packages/api-client/src/client';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeClient(overrides: Partial<{
  get: jest.Mock;
  post: jest.Mock;
  put: jest.Mock;
  delete: jest.Mock;
}>): ApiClient {
  return {
    axiosInstance: {
      get: overrides.get ?? jest.fn(),
      post: overrides.post ?? jest.fn(),
      put: overrides.put ?? jest.fn(),
      delete: overrides.delete ?? jest.fn(),
    },
  } as unknown as ApiClient;
}

// ---------------------------------------------------------------------------
// checkInToCourt
// ---------------------------------------------------------------------------

describe('checkInToCourt', () => {
  const mockCheckIn = {
    id: 7,
    court_id: 3,
    checked_in_at: '2026-06-21T10:00:00Z',
    expires_at: '2026-06-21T14:00:00Z',
  };

  it('calls POST /api/courts/{id}/check-in', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockCheckIn });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    await methods.checkInToCourt(3);

    expect(mockPost).toHaveBeenCalledWith('/api/courts/3/check-in');
  });

  it('returns the check-in record from the response', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockCheckIn });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    const result = await methods.checkInToCourt(3);

    expect(result).toEqual(mockCheckIn);
  });

  it('uses the provided courtId in the URL', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: { ...mockCheckIn, court_id: 99 } });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    await methods.checkInToCourt(99);

    expect(mockPost.mock.calls[0][0]).toBe('/api/courts/99/check-in');
  });
});

// ---------------------------------------------------------------------------
// checkOutOfCourt
// ---------------------------------------------------------------------------

describe('checkOutOfCourt', () => {
  const mockCheckOut = { court_id: 3, checked_out: true };

  it('calls DELETE /api/courts/{id}/check-in', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockCheckOut });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    await methods.checkOutOfCourt(3);

    expect(mockDelete).toHaveBeenCalledWith('/api/courts/3/check-in');
  });

  it('returns the checkout confirmation from the response', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockCheckOut });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    const result = await methods.checkOutOfCourt(3);

    expect(result).toEqual({ court_id: 3, checked_out: true });
  });

  it('uses the provided courtId in the URL', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: { court_id: 42, checked_out: true } });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    await methods.checkOutOfCourt(42);

    expect(mockDelete.mock.calls[0][0]).toBe('/api/courts/42/check-in');
  });
});

// ---------------------------------------------------------------------------
// getCourtCheckIns
// ---------------------------------------------------------------------------

describe('getMyCourtCheckIn', () => {
  it.each([null, { court_id: 5, expires_at: '2026-12-06T05:00:00Z' }])(
    'returns the signed-in player’s check-in receipt or null', async (data) => {
      const get = jest.fn().mockResolvedValue({ data });
      const methods = createApiMethods(makeClient({ get }));

      expect(await methods.getMyCourtCheckIn()).toEqual(data);
      expect(get).toHaveBeenCalledWith('/api/users/me/court-check-in');
    },
  );
});

describe('getCourtCheckIns', () => {
  const mockResponse = {
    total: 2,
    breakdown: [
      { level: 'Intermediate', gender: 'Women', count: 1 },
      { level: 'Advanced', gender: 'Men', count: 1 },
    ],
  };

  it('calls GET /api/public/courts/{slug}/check-ins with a string slug', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockResponse });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getCourtCheckIns('manhattan-beach');

    expect(mockGet.mock.calls[0][0]).toBe('/api/public/courts/manhattan-beach/check-ins');
  });

  it('calls GET /api/public/courts/{id}/check-ins with a numeric id', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockResponse });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getCourtCheckIns(5);

    expect(mockGet).toHaveBeenCalledWith('/api/public/courts/5/check-ins', { params: { by_id: true } });
  });

  it('returns total and breakdown array', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockResponse });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourtCheckIns('manhattan-beach');

    expect(result.total).toBe(2);
    expect(result.breakdown).toHaveLength(2);
    expect(result.breakdown[0].level).toBe('Intermediate');
    expect(result.breakdown[0].gender).toBe('Women');
    expect(result.breakdown[0].count).toBe(1);
  });

  it('returns empty breakdown when no one is checked in', async () => {
    const emptyResponse = { total: 0, breakdown: [] };
    const mockGet = jest.fn().mockResolvedValue({ data: emptyResponse });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourtCheckIns('empty-court');

    expect(result.total).toBe(0);
    expect(result.breakdown).toEqual([]);
  });

  it('handles null level and gender in breakdown items', async () => {
    const nullResponse = {
      total: 1,
      breakdown: [{ level: null, gender: null, count: 1 }],
    };
    const mockGet = jest.fn().mockResolvedValue({ data: nullResponse });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourtCheckIns('some-court');

    expect(result.breakdown[0].level).toBeNull();
    expect(result.breakdown[0].gender).toBeNull();
    expect(result.breakdown[0].count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// createCourtReview
// ---------------------------------------------------------------------------

describe('createCourtReview', () => {
  const mockReviewAction = {
    review_id: 55,
    average_rating: 4.5,
    review_count: 11,
  };

  it('calls POST /api/courts/{id}/reviews', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    await methods.createCourtReview(3, { rating: 5 });

    expect(mockPost.mock.calls[0][0]).toBe('/api/courts/3/reviews');
  });

  it('forwards the input body to the API', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    const input = { rating: 4, review_text: 'Great courts', tag_ids: [1, 2] };
    await methods.createCourtReview(3, input);

    expect(mockPost.mock.calls[0][1]).toEqual(input);
  });

  it('returns the review action response', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    const result = await methods.createCourtReview(3, { rating: 5 });

    expect(result).toEqual(mockReviewAction);
  });

  it('accepts a review with only a rating (no optional fields)', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    await methods.createCourtReview(3, { rating: 3 });

    expect(mockPost).toHaveBeenCalledWith('/api/courts/3/reviews', { rating: 3 });
  });
});

// ---------------------------------------------------------------------------
// updateCourtReview
// ---------------------------------------------------------------------------

describe('updateCourtReview', () => {
  const mockReviewAction = {
    review_id: 55,
    average_rating: 4.2,
    review_count: 11,
  };

  it('calls PUT /api/courts/{courtId}/reviews/{reviewId}', async () => {
    const mockPut = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ put: mockPut });
    const methods = createApiMethods(client);

    await methods.updateCourtReview(3, 55, { rating: 4 });

    expect(mockPut.mock.calls[0][0]).toBe('/api/courts/3/reviews/55');
  });

  it('forwards the update input body to the API', async () => {
    const mockPut = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ put: mockPut });
    const methods = createApiMethods(client);

    const input = { rating: 4, review_text: 'Updated text', tag_ids: [3] };
    await methods.updateCourtReview(3, 55, input);

    expect(mockPut.mock.calls[0][1]).toEqual(input);
  });

  it('returns the updated review action response', async () => {
    const mockPut = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ put: mockPut });
    const methods = createApiMethods(client);

    const result = await methods.updateCourtReview(3, 55, { rating: 4 });

    expect(result).toEqual(mockReviewAction);
  });

  it('accepts a partial update with only review_text', async () => {
    const mockPut = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ put: mockPut });
    const methods = createApiMethods(client);

    await methods.updateCourtReview(3, 55, { review_text: 'Just updated text' });

    expect(mockPut).toHaveBeenCalledWith(
      '/api/courts/3/reviews/55',
      { review_text: 'Just updated text' },
    );
  });
});

// ---------------------------------------------------------------------------
// deleteCourtReview
// ---------------------------------------------------------------------------

describe('deleteCourtReview', () => {
  const mockReviewAction = {
    review_id: null,
    average_rating: 4.1,
    review_count: 10,
  };

  it('calls DELETE /api/courts/{courtId}/reviews/{reviewId}', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    await methods.deleteCourtReview(3, 55);

    expect(mockDelete.mock.calls[0][0]).toBe('/api/courts/3/reviews/55');
  });

  it('returns the post-deletion review action response', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    const result = await methods.deleteCourtReview(3, 55);

    expect(result).toEqual(mockReviewAction);
  });

  it('uses both courtId and reviewId in the URL', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    await methods.deleteCourtReview(7, 22);

    expect(mockDelete.mock.calls[0][0]).toBe('/api/courts/7/reviews/22');
  });

  it('returns null review_id after deletion', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockReviewAction });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    const result = await methods.deleteCourtReview(3, 55);

    expect(result.review_id).toBeNull();
    expect(result.review_count).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// getCourtTags
// ---------------------------------------------------------------------------

describe('getCourtTags', () => {
  const mockTags = [
    { id: 1, name: 'Great Sand', slug: 'great-sand', category: 'quality', sort_order: 0 },
    { id: 2, name: 'Lively', slug: 'lively', category: 'vibe', sort_order: 1 },
  ];

  it('calls GET /api/public/courts/tags', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockTags });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getCourtTags();

    expect(mockGet.mock.calls[0][0]).toBe('/api/public/courts/tags');
  });

  it('returns the list of curated tags', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockTags });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourtTags();

    expect(result).toHaveLength(2);
    expect(result[0].category).toBe('quality');
  });
});

// ---------------------------------------------------------------------------
// saveCourt
// ---------------------------------------------------------------------------

describe('saveCourt', () => {
  const mockSaved = { court_id: 5, saved: true };

  it('calls POST /api/users/me/courts with the court_id body', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockSaved });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    await methods.saveCourt(5);

    expect(mockPost).toHaveBeenCalledWith('/api/users/me/courts', { court_id: 5 });
  });

  it('returns the saved state from the response', async () => {
    const mockPost = jest.fn().mockResolvedValue({ data: mockSaved });
    const client = makeClient({ post: mockPost });
    const methods = createApiMethods(client);

    const result = await methods.saveCourt(5);

    expect(result).toEqual({ court_id: 5, saved: true });
  });
});

// ---------------------------------------------------------------------------
// unsaveCourt
// ---------------------------------------------------------------------------

describe('unsaveCourt', () => {
  const mockUnsaved = { court_id: 5, saved: false };

  it('calls DELETE /api/users/me/courts/{id}', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockUnsaved });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    await methods.unsaveCourt(5);

    expect(mockDelete).toHaveBeenCalledWith('/api/users/me/courts/5');
  });

  it('returns the unsaved state from the response', async () => {
    const mockDelete = jest.fn().mockResolvedValue({ data: mockUnsaved });
    const client = makeClient({ delete: mockDelete });
    const methods = createApiMethods(client);

    const result = await methods.unsaveCourt(5);

    expect(result).toEqual({ court_id: 5, saved: false });
  });
});

// ---------------------------------------------------------------------------
// getMyCourts
// ---------------------------------------------------------------------------

describe('getMyCourts', () => {
  const mockCards = [
    { id: 3, name: 'Saved Court', is_saved: true },
    { id: 4, name: 'Another Saved Court', is_saved: true },
  ];

  it('calls GET /api/users/me/courts', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockCards });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getMyCourts();

    expect(mockGet).toHaveBeenCalledWith('/api/users/me/courts');
  });

  it('returns the saved court cards from the response', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockCards });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getMyCourts();

    expect(result).toHaveLength(2);
    expect(result[0].is_saved).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// getCourts — distance sorting hinges on the correct param names
// ---------------------------------------------------------------------------

describe('getCourts', () => {
  const mockCourts = [
    { id: 1, name: 'A Court', distance_miles: 2.1 },
    { id: 2, name: 'B Court', distance_miles: 0.3 },
  ];

  it('calls GET /api/public/courts', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockCourts });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getCourts();

    expect(mockGet.mock.calls[0][0]).toBe('/api/public/courts');
  });

  it('forwards user_lat/user_lng so the backend distance-sorts (regression: not lat/lon)', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockCourts });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getCourts({ user_lat: 32.78, user_lng: -117.23 });

    expect(mockGet.mock.calls[0][1]).toEqual({
      params: { user_lat: 32.78, user_lng: -117.23 },
    });
  });

  it('forwards a location_id filter', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockCourts });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getCourts({ location_id: 'socal_sd' });

    expect(mockGet.mock.calls[0][1]).toEqual({ params: { location_id: 'socal_sd' } });
  });

  it('unwraps a paginated { items } envelope', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: { items: mockCourts } });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourts();

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(1);
  });

  it('returns a bare array response as-is', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockCourts });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourts();

    expect(result).toEqual(mockCourts);
  });

  it('retrieves every page so picker search is not limited to page one', async () => {
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      name: `Court ${index + 1}`,
    }));
    const lastCourt = { id: 21, name: 'Hidden Beach Court' };
    const mockGet = jest
      .fn()
      .mockResolvedValueOnce({
        data: {
          items: firstPage,
          total_count: 21,
          page: 1,
          page_size: 20,
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [lastCourt],
          total_count: 21,
          page: 2,
          page_size: 20,
        },
      });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getCourts({
      user_lat: 32.78,
      user_lng: -117.23,
      all: true,
    });

    expect(result).toHaveLength(21);
    expect(result[20]).toEqual(lastCourt);
    expect(mockGet).toHaveBeenNthCalledWith(2, '/api/public/courts', {
      params: {
        user_lat: 32.78,
        user_lng: -117.23,
        page: 2,
        page_size: 20,
      },
    });
  });
});

// ---------------------------------------------------------------------------
// getPlayerHomeCourts — supplies the home-court coordinate fallback
// ---------------------------------------------------------------------------

describe('getPlayerHomeCourts', () => {
  const mockHomeCourts = [
    { id: 5, name: 'Mission Bay', address: '1 Beach Rd', latitude: 32.78, longitude: -117.23, position: 0 },
  ];

  it('calls GET /api/players/{playerId}/home-courts', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockHomeCourts });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    await methods.getPlayerHomeCourts(42);

    expect(mockGet.mock.calls[0][0]).toBe('/api/players/42/home-courts');
  });

  it('returns home courts with coordinates', async () => {
    const mockGet = jest.fn().mockResolvedValue({ data: mockHomeCourts });
    const client = makeClient({ get: mockGet });
    const methods = createApiMethods(client);

    const result = await methods.getPlayerHomeCourts(42);

    expect(result[0].latitude).toBe(32.78);
    expect(result[0].longitude).toBe(-117.23);
  });
});

describe('setPlayerHomeCourts', () => {
  it('replaces the ordered home-court ids and returns the response', async () => {
    const orderedCourts = [
      { id: 9, name: 'North Beach', position: 0 },
      { id: 4, name: 'South Beach', position: 1 },
    ];
    const mockPut = jest.fn().mockResolvedValue({ data: orderedCourts });
    const methods = createApiMethods(makeClient({ put: mockPut }));

    await expect(methods.setPlayerHomeCourts(42, [9, 4])).resolves.toEqual(orderedCourts);
    expect(mockPut).toHaveBeenCalledWith('/api/players/42/home-courts', {
      court_ids: [9, 4],
    });
  });
});

describe('getPlaceholderCourt', () => {
  it('requests the private court for the named location', async () => {
    const placeholder = { id: 91, name: 'Other / Private Court', location_id: 'montreal' };
    const mockGet = jest.fn().mockResolvedValue({ data: placeholder });
    const methods = createApiMethods(makeClient({ get: mockGet }));

    await expect(methods.getPlaceholderCourt('montreal')).resolves.toEqual(placeholder);
    expect(mockGet).toHaveBeenCalledWith('/api/courts/placeholder', {
      params: { location_id: 'montreal' },
    });
  });
});
