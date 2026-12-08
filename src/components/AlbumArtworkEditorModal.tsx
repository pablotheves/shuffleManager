import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, LoaderCircle, Search, Upload, X } from 'lucide-react';

interface ArtworkSuggestion {
  title: string;
  artist: string;
  artworkUrl: string;
  year?: string;
}

interface AlbumArtworkEditorModalProps {
  album: string;
  artist: string;
  currentArtwork?: string;
  onClose: () => void;
  onSave: (source: string) => Promise<void>;
}

export const AlbumArtworkEditorModal: React.FC<AlbumArtworkEditorModalProps> = ({
  album,
  artist,
  currentArtwork,
  onClose,
  onSave,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedArtwork, setSelectedArtwork] = useState<string | undefined>();
  const [suggestions, setSuggestions] = useState<ArtworkSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();

  const searchSuggestions = async () => {
    setIsSearching(true);
    setError(undefined);
    try {
      const result = await window.shuffleApi.searchAlbumArtworkSuggestions(album, artist);
      if (!result.success) {
        setError(result.error || 'Não foi possível buscar sugestões de capas.');
        return;
      }
      setSuggestions(result.suggestions);
    } catch (searchError) {
      setError(
        searchError instanceof Error
          ? searchError.message
          : 'Falha ao buscar sugestões de capas.'
      );
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    void searchSuggestions();
  }, [album, artist]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Escolha uma imagem JPG, PNG, GIF ou WEBP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('A imagem deve ter menos de 8 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('Não foi possível ler o arquivo de imagem.');
        return;
      }
      setSelectedArtwork(reader.result);
      setError(undefined);
    };
    reader.onerror = () => setError('Não foi possível ler o arquivo de imagem.');
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    if (!selectedArtwork) return;
    setIsSaving(true);
    setError(undefined);
    try {
      await onSave(selectedArtwork);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'Não foi possível salvar a capa.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="album-artwork-editor-title"
        className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#11141c] shadow-2xl"
      >
        <header className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2 id="album-artwork-editor-title" className="text-base font-semibold text-white">
              Capa do álbum
            </h2>
            <p className="mt-1 truncate text-xs text-slate-400">
              {album} · {artist}
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[calc(90vh-140px)] overflow-y-auto p-5">
          <div className="grid gap-5 md:grid-cols-[180px_1fr]">
            <div className="flex flex-col items-center gap-3">
              <div className="aspect-square w-full max-w-[180px] overflow-hidden rounded-xl border border-white/10 bg-white/5">
                {(selectedArtwork || currentArtwork) ? (
                  <img
                    src={selectedArtwork || currentArtwork}
                    alt="Prévia da capa selecionada"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-500">
                    <ImagePlus className="h-12 w-12" />
                  </div>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
              >
                <Upload className="h-3.5 w-3.5" />
                Enviar imagem
              </button>
              <p className="text-center text-[10px] text-slate-500">JPG, PNG, GIF ou WEBP · máx. 8 MB</p>
            </div>

            <div className="min-w-0">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-white">Sugestões online</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Selecione uma capa para visualizar antes de salvar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void searchSuggestions()}
                  disabled={isSearching}
                  aria-label="Buscar sugestões novamente"
                  className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                >
                  {isSearching ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                </button>
              </div>
              {isSearching && suggestions.length === 0 ? (
                <div className="flex h-32 items-center justify-center gap-2 text-xs text-slate-400">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Buscando capas...
                </div>
              ) : suggestions.length > 0 ? (
                <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                  {suggestions.map((suggestion) => {
                    const selected = selectedArtwork === suggestion.artworkUrl;
                    return (
                      <button
                        key={`${suggestion.title}::${suggestion.artist}::${suggestion.artworkUrl}`}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedArtwork(suggestion.artworkUrl);
                          setError(undefined);
                        }}
                        className={`group overflow-hidden rounded-lg border text-left transition-colors ${
                          selected
                            ? 'border-cyan-400 ring-1 ring-cyan-400/50'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <div className="relative aspect-square bg-white/5">
                          <img
                            src={suggestion.artworkUrl}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                          {selected && (
                            <span className="absolute right-2 top-2 rounded-full bg-cyan-400 p-1 text-slate-950">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <div className="p-2">
                          <p className="truncate text-[11px] font-medium text-white">
                            {suggestion.title}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {suggestion.artist}
                            {suggestion.year ? ` · ${suggestion.year}` : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                !isSearching && (
                  <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-white/10 px-4 text-center text-xs text-slate-500">
                    Nenhuma sugestão encontrada. Você pode enviar uma imagem local.
                  </div>
                )
              )}
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-white/10 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg px-4 py-2 text-xs text-slate-300 transition-colors hover:bg-white/5 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!selectedArtwork || isSaving}
            className="flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSaving && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            Salvar capa
          </button>
        </footer>
      </section>
    </div>
  );
};
