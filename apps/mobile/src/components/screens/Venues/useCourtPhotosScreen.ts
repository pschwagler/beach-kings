/**
 * Data hook for the Court Photos gallery screen.
 *
 * Fetches the photo list for a court, derives a header (court name +
 * address) from the court detail endpoint, and exposes an upload helper
 * that picks an image and POSTs it to the backend.
 */

import { isRetryableQueryError, shouldShowReadError } from '@/infrastructure/query/retryPolicy';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/lib/api';
import type { Court, CourtPhoto } from '@beach-kings/shared';
import { useAuth } from '@/contexts/AuthContext';
import { courtQueries } from '@/features/courts';

export interface CourtPhotosHeader {
  readonly id: number | null;
  readonly name: string;
  readonly address: string | null;
}

export interface UseCourtPhotosScreenResult {
  readonly photos: readonly CourtPhoto[];
  readonly header: CourtPhotosHeader;
  readonly isLoading: boolean;
  readonly error: Error | null;
  readonly isRefreshing: boolean;
  readonly isUploading: boolean;
  readonly uploadError: Error | null;
  readonly canRetryUpload: boolean;
  readonly onRefresh: () => void;
  readonly onRetry: () => void;
  readonly onUploadPhoto: (caption?: string) => Promise<CourtPhoto | undefined>;
  readonly onRetryUpload: () => Promise<CourtPhoto | undefined>;
}

type PhotoDraft = {
  readonly owner: string;
  readonly file: { readonly uri: string; readonly name: string; readonly type: string };
  readonly caption?: string;
};

function buildHeader(court: Court | null): CourtPhotosHeader {
  if (court == null) {
    return { id: null, name: 'Court Photos', address: null };
  }
  const cityState = [court.city, court.state].filter(Boolean).join(', ');
  const address =
    court.address != null && court.address.length > 0
      ? cityState.length > 0
        ? `${court.address} · ${cityState}`
        : court.address
      : cityState.length > 0
        ? cityState
        : null;
  return {
    id: typeof court.id === 'string' ? Number(court.id) : court.id,
    name: court.name ?? 'Court Photos',
    address,
  };
}

/**
 * Fetches photos + court header for a court by id or slug.
 *
 * The court detail call is best-effort: if it fails we still render the
 * photos with a generic header rather than blocking the gallery.
 */
export function useCourtPhotosScreen(
  idOrSlug: number | string,
): UseCourtPhotosScreenResult {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<Error | null>(null);
  const { user } = useAuth();
  const owner = `${user?.id ?? 0}/${idOrSlug}`;
  const ownerRef = useRef<string | null>(owner);
  const draft = useRef<PhotoDraft | null>(null);
  if (owner !== ownerRef.current) {
    ownerRef.current = owner;
    draft.current = null;
  }
  useLayoutEffect(() => {
    ownerRef.current = owner;
    return () => { ownerRef.current = null; };
  }, [owner]);

  const { data, isLoading, error, isRefetching, refetch } = useQuery(
    courtQueries.photos(user?.id ?? 0, idOrSlug),
  );

  const onRefresh = useCallback(() => {
    return refetch({ cancelRefetch: false });
  }, [refetch]);

  const onRetry = useCallback(() => {
    void refetch({ cancelRefetch: false });
  }, [refetch]);

  const onUploadPhoto = useCallback(
    async (caption?: string, retry = false) => {
      if (ownerRef.current !== owner) return;
      setUploadError(null);
      const courtId =
        data?.court != null
          ? typeof data.court.id === 'string'
            ? Number(data.court.id)
            : data.court.id
          : typeof idOrSlug === 'string'
            ? Number(idOrSlug)
            : idOrSlug;
      if (!Number.isFinite(courtId)) {
        const err = new Error('Cannot upload — court id is not numeric');
        setUploadError(err);
        throw err;
      }

      // No media-library permission request: the system photo picker
      // (iOS PHPickerViewController / Android Photo Picker) runs out-of-process
      // and returns only the user-selected asset, so it needs no permission.
      // Gating on requestMediaLibraryPermissionsAsync would needlessly block
      // users on "Limited Access" without improving privacy.
      if (!retry) {
        const picked = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: false,
          quality: 0.9,
        });
        if (picked.canceled || picked.assets.length === 0 || ownerRef.current !== owner) return;
        const asset = picked.assets[0];
        const name = asset.fileName ?? asset.uri.split('/').pop() ?? `court-${Date.now()}.jpg`;
        const type = asset.mimeType ?? (name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
        draft.current = { owner, file: { uri: asset.uri, name, type }, caption };
      }
      const photo = draft.current;
      if (photo?.owner !== owner) return;

      setIsUploading(true);
      try {
        const uploaded = await api.uploadCourtPhoto(courtId as number, photo.file, photo.caption);
        if (draft.current === photo) draft.current = null;
        if (ownerRef.current !== owner) return;
        void refetch({ cancelRefetch: false });
        return uploaded;
      } catch (err) {
        if (!isRetryableQueryError(err) && draft.current === photo) draft.current = null;
        if (ownerRef.current !== owner) return;
        const wrapped = err instanceof Error ? err : new Error('Upload failed');
        setUploadError(wrapped);
        throw wrapped;
      } finally {
        if (ownerRef.current === owner) setIsUploading(false);
      }
    },
    [data, idOrSlug, owner, refetch],
  );
  const onRetryUpload = useCallback(() => onUploadPhoto(undefined, true), [onUploadPhoto]);

  return {
    photos: data?.photos ?? [],
    header: buildHeader(data?.court ?? null),
    isLoading,
    error: shouldShowReadError(data, error) ? error : null,
    isRefreshing: isRefetching,
    isUploading,
    uploadError,
    canRetryUpload: draft.current?.owner === owner,
    onRefresh,
    onRetry,
    onUploadPhoto,
    onRetryUpload,
  };
}
