# StockScan v2

Sistema de aferição de estoque — arquitetura server-first, multi-tenant, auth segura.

## Stack

- **Next.js 14** App Router (server components)
- **Firebase Firestore** (multi-tenant via subcoleções)
- **bcryptjs** (hash de senhas — nunca texto plano)
- **jose** (JWT para sessões)
- **Zod** (validação de DTOs)
- **TypeScript** estrito

---

## Configuração inicial

### 1. Variáveis de ambiente

```bash
cp .env.local.example .env.local
```

Preencha no `.env.local`:
- `FIREBASE_ADMIN_CLIENT_EMAIL` — conta de serviço do Firebase
- `FIREBASE_ADMIN_PRIVATE_KEY` — chave privada (com `\n` literais)
- `JWT_SECRET` — string aleatória de 64+ chars

Gere o JWT_SECRET:
```bash
openssl rand -base64 64
```

Gere as credenciais Firebase Admin:
> Firebase Console → Configurações do projeto → Contas de serviço → Gerar nova chave privada

### 2. Instalar dependências

```bash
npm install
```

### 3. Migrar senhas do sistema legado

**ANTES** de subir o novo sistema, rode o script de migração:

```bash
npm run migrate:passwords
```

O script:
- Lê todos os usuários da coleção `users` (legada)
- Gera `bcrypt hash` (custo 12) para cada senha em texto plano
- Cria o usuário em `tenants/afericao-estoque-default/users/{id}`
- Remove o campo `pass` inseguro do documento legado
- É **idempotente** — pode rodar várias vezes sem duplicar dados

### 4. Deploy das Firestore Rules

```bash
firebase deploy --only firestore:rules
```

### 5. Rodar em desenvolvimento

```bash
npm run dev
```

---

## Estrutura de pastas

```
src/
├── app/
│   ├── api/           # Route handlers (server-only)
│   │   ├── auth/      # login, register, logout
│   │   ├── sessions/  # CRUD de sessões de contagem
│   │   └── imports/   # Parse de TXT SAP
│   ├── (auth)/        # Páginas públicas (login, register)
│   └── (app)/         # Páginas autenticadas
├── modules/
│   ├── auth/          # hashPassword, login, register, JWT
│   ├── inventory/     # createSession, submitResult, KPIs
│   ├── imports/       # parsePositionsFromText
│   └── tenancy/       # createTenant, resolveTenant, seedDemo
├── lib/
│   ├── firebase/
│   │   ├── admin.ts   # Admin SDK (server only)
│   │   └── client.ts  # Client SDK (browser)
│   └── types.ts       # Todos os tipos TypeScript
├── components/        # Componentes React
└── middleware.ts      # Edge: auth + tenant resolution
scripts/
├── migrate-passwords.ts  # Migração one-time de senhas legacy
└── migrate-to-multitenant.ts  # (próxima fase)
```

---

## Modelo de dados (Firestore)

```
tenants/{tenantId}/
  users/{userId}           → User (com passwordHash, sem pass)
  warehouses/{id}          → Warehouse
  sessions/{sessionId}/
    positions/{code}       → Position
    results/{resultId}     → Result
    audit_log/{logId}      → AuditLog (imutável)
  config/{docId}           → configurações do tenant
```

---

## Segurança implementada

| Problema legado | Solução v2 |
|---|---|
| Senha em texto plano no Firestore | bcrypt (custo 12) |
| Sem isolamento de dados | Multi-tenant via subcoleções |
| Session via `localStorage` | Cookie `HttpOnly` + JWT assinado |
| Sem audit trail | `audit_log` imutável por sessão |
| Sem validação de entrada | Zod em todas as API routes |
| Regras Firestore abertas | Isolamento por `tenantId` no token |

---

## Próximas fases

- **Fase 2:** Sessões de contagem, UI Next.js
- **Fase 3:** Dashboard de gestão com KPIs
- **Fase 4:** Modo offline (Service Worker + IndexedDB)
- **Fase 5:** Onboarding, alertas, ROI
