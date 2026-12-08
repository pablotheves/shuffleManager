# Shuffle Manager

Aplicativo desktop para explorar e gerenciar a biblioteca de um iPod Shuffle, com foco na 4ª geração. A interface combina uma biblioteca visual com uma fila de alterações revisável antes da sincronização.

## Recursos

- Navegação por músicas, álbuns e playlists.
- Reprodução e busca na biblioteca.
- Edição de capas de álbum, com envio de imagem ou sugestões online.
- Recomendações de álbuns com base na biblioteca, usando o Deezer.
- Indicadores de duplicatas e detalhes de armazenamento.
- Criação, renomeação e remoção de playlists.
- Fila de alterações com revisão antes de gravá-las no iPod.
- Seleção da cor do iPod, lembrada pelo nome do dispositivo.

## Requisitos

- Windows 10 ou 11 (64 bits) para usar a versão portátil fornecida pelo projeto.
- Node.js e npm para executar a partir do código-fonte.
- Um iPod conectado como unidade USB, com a pasta `iPod_Control` disponível, para acessar e sincronizar a biblioteca.

## Executar a partir do código-fonte

```powershell
npm install
npm start
```

`npm start` compila o projeto e abre o aplicativo Electron.

Para iniciar somente a interface web durante o desenvolvimento:

```powershell
npm run dev:web
```

Alguns recursos dependem da integração com Electron e não estarão disponíveis na interface web isolada.

## Build

Compilar a interface e o processo Electron:

```powershell
npm run build
```

Gerar o executável portátil para Windows:

```powershell
npm run dist
```

O executável é salvo em `release/`, com o nome `Shuffle-Manager-<versão>-Portable.exe`.

## Sincronização segura

As alterações feitas na biblioteca são apresentadas para revisão antes de serem gravadas no dispositivo. Faça uma cópia de segurança dos dados do iPod antes de sincronizar e não desconecte o dispositivo durante a operação.

## Tecnologias

- React e TypeScript
- Electron
- Vite
- Tailwind CSS

## Licença

ISC
