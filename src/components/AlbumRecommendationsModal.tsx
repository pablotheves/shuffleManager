import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Headphones,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';

interface AlbumRecommendation {
  id: number;
  title: string;
  artist: string;
  coverUrl: string;
  url: string;
  year?: string;
  basedOn: string;
}

interface LibraryAlbum {
  title: string;
  artist: string;
}

interface AlbumRecommendationsModalProps {
  libraryAlbums: LibraryAlbum[];
  ownedAlbums: { title: string; artist: string }[];
  onClose: () => void;
}

export const AlbumRecommendationsModal: React.FC<AlbumRecommendationsModalProps> = ({
  libraryAlbums,
  ownedAlbums,
  onClose,
}) => {
  const [suggestions, setSuggestions] = useState<AlbumRecommendation[]>([]);
  const [seedAlbums, setSeedAlbums] = useState<LibraryAlbum[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [refreshRequest, setRefreshRequest] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const availableAlbums = libraryAlbums.filter(
      (album) =>
        album.title.trim() &&
        album.artist.trim() &&
        album.title.toLowerCase() !== 'unknown album' &&
        album.artist.toLowerCase() !== 'unknown artist'
    );
    const shuffledAlbums = [...availableAlbums];
    const sampleSize = Math.min(2, shuffledAlbums.length);
    for (let index = 0; index < sampleSize; index += 1) {
      const randomIndex = index + Math.floor(Math.random() * (shuffledAlbums.length - index));
      [shuffledAlbums[index], shuffledAlbums[randomIndex]] = [
        shuffledAlbums[randomIndex],
        shuffledAlbums[index],
      ];
    }
    const selectedAlbums = shuffledAlbums.slice(0, sampleSize);
    setSeedAlbums(selectedAlbums);
    setIsLoading(true);
    setError(undefined);
    setSuggestions([]);

    if (selectedAlbums.length === 0) {
      setIsLoading(false);
      return () => {
        cancelled = true;
      };
    }

    window.shuffleApi
      .getAlbumRecommendations(selectedAlbums, ownedAlbums)
      .then((result) => {
        if (cancelled) return;
        if (!result.success) {
          setSuggestions([]);
          setError(result.error || 'Não foi possível buscar sugestões no Deezer.');
          return;
        }
        setSuggestions(result.suggestions);
      })
      .catch((requestError: unknown) => {
        if (cancelled) return;
        setSuggestions([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'Falha ao buscar sugestões de álbuns.'
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [libraryAlbums, ownedAlbums, refreshRequest]);

  const openAlbum = async (recommendation: AlbumRecommendation) => {
    setError(undefined);
    try {
      const result = await window.shuffleApi.openDeezerAlbum(recommendation.url);
      if (!result.success) {
        setError(result.error || 'Não foi possível abrir o álbum no Deezer.');
      }
    } catch (openError) {
      setError(
        openError instanceof Error
          ? openError.message
          : 'Falha ao abrir o álbum no Deezer.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="album-recommendations-title"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12141b] shadow-2xl"
      >
        <header className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 rounded-xl bg-amber-400/10 p-2 text-amber-300">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 id="album-recommendations-title" className="text-base font-semibold text-white">
                Álbuns para ouvir
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Sorteamos até dois álbuns da sua biblioteca e buscamos artistas parecidos no Deezer.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Sortear outros álbuns e atualizar sugestões"
              title="Sortear outros álbuns"
              onClick={() => setRefreshRequest((request) => request + 1)}
              disabled={isLoading || libraryAlbums.length === 0}
              className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              aria-label="Fechar sugestões"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {seedAlbums.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>Álbuns sorteados:</span>
              {seedAlbums.map((album) => (
                <span
                  key={`${album.title}::${album.artist}`}
                  className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300"
                >
                  {album.title} · {album.artist}
                </span>
              ))}
            </div>
          )}

          {isLoading ? (
            <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-sm text-slate-400">
              <LoaderCircle className="h-7 w-7 animate-spin text-amber-300" />
              Encontrando artistas e álbuns parecidos...
            </div>
          ) : suggestions.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {suggestions.map((album) => (
                <article
                  key={album.id}
                  className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3"
                >
                  <img
                    src={album.coverUrl}
                    alt={`Capa de ${album.title}`}
                    loading="lazy"
                    className="h-20 w-20 shrink-0 rounded-lg bg-white/5 object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <p className="line-clamp-2 text-sm font-semibold text-white">{album.title}</p>
                    <p className="mt-1 truncate text-xs text-slate-400">
                      {album.artist}
                      {album.year ? ` · ${album.year}` : ''}
                    </p>
                    <p className="mt-auto truncate pt-2 text-[10px] text-slate-500">
                      Parecido com {album.basedOn}
                    </p>
                    <button
                      type="button"
                      onClick={() => void openAlbum(album)}
                      className="mt-2 flex w-fit items-center gap-1.5 text-[11px] font-medium text-cyan-300 transition-colors hover:text-cyan-200"
                    >
                      <Headphones className="h-3.5 w-3.5" />
                      Ouvir no Deezer
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-center">
              {seedAlbums.length === 0 ? (
                <>
                  <Headphones className="h-8 w-8 text-slate-500" />
                  <p className="max-w-sm text-sm text-slate-300">
                    Não encontrei álbuns com artista identificado para usar como referência.
                  </p>
                </>
              ) : (
                <>
                  <Sparkles className="h-8 w-8 text-slate-500" />
                  <p className="max-w-sm text-sm text-slate-300">
                    Não encontramos álbuns novos parecidos. Tente sortear outra combinação.
                  </p>
                </>
              )}
              {libraryAlbums.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRefreshRequest((request) => request + 1)}
                  className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Sortear outros álbuns
                </button>
              )}
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {error}
            </p>
          )}
          <p className="mt-4 text-[10px] leading-relaxed text-slate-600">
            Os artistas dos álbuns sorteados são enviados ao Deezer para buscar similares. A lista
            de álbuns que você já tem é usada localmente para ocultar recomendações repetidas.
          </p>
        </div>
      </section>
    </div>
  );
};
