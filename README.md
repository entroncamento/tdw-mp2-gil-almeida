# SPINE

SPINE é uma aplicação web de descoberta musical e arquivo de edições físicas, desenvolvida por **Gil Almeida** para o **Mini Projeto M2A de Tecnologias e Desenvolvimento Web** do Mestrado em Comunicação e Tecnologias Web, Universidade de Aveiro.

**[Abrir o SPINE no Render](https://tdw-mp2-gil-almeida.onrender.com/)**

## Funcionalidades

- **Explore** — pesquisa de álbuns e artistas com dados do MusicBrainz e capas do Cover Art Archive. A pesquisa, os filtros, a ordenação e a paginação ficam no URL.
- **Ficha de álbum** — edições, alinhamento de faixas, scans disponíveis e modelos 3D interativos de CD, vinil e cassete.
- **Library e Archive** — coleção de edições físicas, lista de álbuns por ouvir, avaliações, diário de audição e estatísticas. A importação de ficheiros CSV do Last.fm é processada em background.
- **Perfil e Friends** — quatro favoritos, listas com visibilidade à escolha, pedidos de amizade por `@username`, recomendações entre amigos e comentários.

O catálogo e as fichas podem ser consultados sem sessão. Para explorar a coleção pessoal, as estatísticas e as funcionalidades sociais, usa uma conta. As credenciais de avaliação são partilhadas em privado.

Para preparar uma base descartável para avaliação, segue o [guia de demonstração](docs/demo/README.md).

## Arquitetura

O frontend em **React, TypeScript e Vite** usa React Router para a navegação, TanStack Query para os dados da API e Three.js para os modelos 3D. A **API Laravel** gere sessões, catálogo e biblioteca pessoal. O **PostgreSQL** guarda os dados e a fila de trabalho processada pelo worker.

No Render, o frontend e a API são servidos na mesma origem. A imagem Docker inclui Nginx e PHP-FPM, com um worker integrado na configuração gratuita de avaliação.

## Executar localmente

Para executar o stack completo, instala **Docker com Docker Compose** e segue o [runbook de produção local](docker/production/README.md). O runbook inclui a configuração do ambiente, o arranque e as migrações.

Para correr as verificações de frontend e do servidor Node, usa **Node.js 24** e **pnpm 10.34.3**:

```sh
pnpm install --frozen-lockfile
pnpm check
```

Os testes Laravel correm a partir de `backend/` com `composer test` e uma base de testes PostgreSQL separada. A configuração da suite está em [`backend/phpunit.xml`](backend/phpunit.xml).

## Integração contínua e deploy

O [workflow do GitHub Actions](.github/workflows/ci.yml) verifica o frontend, o servidor Node e o Laravel com PostgreSQL 18. Também constrói a imagem usada no Render e testa as migrações, o arranque do worker e as rotas de saúde e autenticação num stack descartável.

O deploy de avaliação usa a branch `main`, o Dockerfile em `docker/render/Dockerfile` e o health check em `/up`. O [runbook do Render](docker/render/README.md) descreve a configuração e as opções de alojamento. Na instância gratuita, o primeiro pedido depois de um período de inatividade pode demorar enquanto o serviço arranca.
