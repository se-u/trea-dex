RESOLVER_PROGRAM_ID := GAz15sdAxHQGNMFJbEdyDH3U6itjurhpMbSc1n6BgYcZ
DEVNET_RPC := https://api.devnet.solana.com

.PHONY: verify test build

verify:
	@echo "1. Verifying deployed perp_pm_resolver ELF hash on Solana Devnet..."
	solana program dump $(RESOLVER_PROGRAM_ID) /tmp/perp_pm_resolver_onchain.so --url $(DEVNET_RPC) >/dev/null
	@LOCAL_BYTES=$$(wc -c < target/deploy/perp_pm_resolver.so | tr -d ' '); \
	ONCHAIN_HASH=$$(head -c $$LOCAL_BYTES /tmp/perp_pm_resolver_onchain.so | shasum -a 256 | awk '{print $$1}'); \
	LOCAL_HASH=$$(shasum -a 256 target/deploy/perp_pm_resolver.so | awk '{print $$1}'); \
	echo "  On-chain SHA-256: $$ONCHAIN_HASH"; \
	echo "  Local    SHA-256: $$LOCAL_HASH"; \
	test "$$ONCHAIN_HASH" = "$$LOCAL_HASH" && echo "  PASS: On-chain program matches local build byte-for-byte."
	@echo "2. Running Rust unit & negative-guard tests..."
	cargo test -p perp-pm-resolver
	@echo "3. Running TypeScript intent & MCP tests..."
	pnpm --filter solana-trading-backend exec vitest run src/__tests__/hedged-intent-parser.test.ts

build:
	anchor build --program-name perp_pm_resolver
	pnpm build
