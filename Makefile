TREA_HEDGE_PROGRAM_ID := 2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y
TREA_CORE_PROGRAM_ID := E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE
LOCAL_RPC := http://127.0.0.1:8899

.PHONY: verify verify-surfpool test test-e2e build

verify:
	@echo "1. Running Rust unit & negative-guard tests (trea-core + trea-hedge)..."
	cargo test
	@echo "2. Running TypeScript unit, Velocity, pm-AMM & zkTLS tests..."
	pnpm test
	@echo "3. Running TypeScript typecheck & production Vite build..."
	pnpm build:web

verify-surfpool:
	@echo "Verifying deployed trea_hedge ELF hash on Surfpool ($(LOCAL_RPC))..."
	solana program dump $(TREA_HEDGE_PROGRAM_ID) /tmp/trea_hedge_onchain.so --url $(LOCAL_RPC) >/dev/null
	@LOCAL_BYTES=$$(wc -c < target/deploy/trea_hedge.so | tr -d ' '); \
	ONCHAIN_HASH=$$(head -c $$LOCAL_BYTES /tmp/trea_hedge_onchain.so | shasum -a 256 | awk '{print $$1}'); \
	LOCAL_HASH=$$(shasum -a 256 target/deploy/trea_hedge.so | awk '{print $$1}'); \
	echo "  On-chain SHA-256: $$ONCHAIN_HASH"; \
	echo "  Local    SHA-256: $$LOCAL_HASH"; \
	test "$$ONCHAIN_HASH" = "$$LOCAL_HASH" && echo "  PASS: On-chain trea_hedge matches local build byte-for-byte."

test: verify

test-e2e:
	@echo "Running Surfpool E2E scripts against $(LOCAL_RPC)..."
	SOLANA_RPC_URL=$(LOCAL_RPC) npx tsx scripts/e2e-zktls.ts
	SOLANA_RPC_URL=$(LOCAL_RPC) npx tsx scripts/e2e-shield.ts
	SOLANA_RPC_URL=$(LOCAL_RPC) npx tsx scripts/e2e-vault.ts

build:
	anchor build
	pnpm build
