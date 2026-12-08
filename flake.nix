{
  description = "fuguo-api";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    nix-node-build = {
      url = "github:boxfish-jp/nix-node-build";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
      nix-node-build,
      ...
    }:
    let
      homeManagerModule = import ./nix/home_manager_module.nix { inherit self; };
    in
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = import nixpkgs { inherit system; };
        node = pkgs.nodejs_24;
        pnpm = pkgs.pnpm_11;
        src = ./.;
        depsHash = "sha256-XGUUttF4kADzGKeR3P+y6k940lo2WyFWCqGKZ59dApU=";
        deps = nix-node-build.lib.mkNodeDeps {
          inherit
            pkgs
            pnpm
            src
            depsHash
            ;
          packageManager = "pnpm";
        };
        mkNodeApp = args: nix-node-build.lib.mkNodeApp ({ inherit pkgs; } // args);
        biomePatch = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
          biome_bin=$(find node_modules/.pnpm -path '*/@biomejs/cli-linux-*/biome' -type f -print -quit)
          if [ -z "$biome_bin" ]; then
            echo "biome binary not found under node_modules/.pnpm" >&2
            exit 1
          fi
          patchelf \
            --set-interpreter "${pkgs.stdenv.cc.bintools.dynamicLinker}" \
            --set-rpath "${pkgs.glibc}/lib" \
            "$biome_bin"
        '';
        mkCheck =
          name: command: extraArgs:
          mkNodeApp (
            {
              pname = "check-${name}";
              inherit
                deps
                pnpm
                src
                ;
              nodejs = node;
              packageManager = "pnpm";
              buildCommand = command;
              installPhase = ''
                runHook preInstall
                mkdir -p $out/bin
                cat > $out/bin/${name} <<EOF
                #!/usr/bin/env bash
                set -euo pipefail
                echo "${name}: ok"
                EOF
                chmod +x $out/bin/${name}
                runHook postInstall
              '';
            }
            // extraArgs
          );
        checks = {
          lint = mkCheck "lint" "pnpm check" {
            preBuild = biomePatch;
            nativeBuildInputs = pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.patchelf;
          };
          typecheck = mkCheck "typecheck" "pnpm typecheck" { };
          test = mkCheck "test" "pnpm test" { };
        };
        home-reporter = pkgs.callPackage ./nix/home-reporter.nix {
          nodejs = pkgs.nodejs_24;
        };
        fhs = pkgs.buildFHSEnv {
          name = "dev";
          targetPkgs = _: [
            pkgs.nodejs_24
            pkgs.pnpm_11
            pkgs.turbo
            pkgs.typescript-language-server
            pkgs.nixd
            pkgs.nixfmt
            pkgs.python3
          ];
          runScript = "bash";
        };
      in
      {
        formatter = pkgs.nixfmt-tree;
        devShells.default = pkgs.mkShell {
          packages = [ fhs ];
          shellHook = ''
            if [[ -z $DIRENV_IN_ENVRC ]]; then
              exec ${fhs}/bin/dev
            fi
          '';
        };
        inherit checks;
        packages = {
          inherit home-reporter;
          default = home-reporter;
        };
        apps = {
          home-reporter = flake-utils.lib.mkApp { drv = home-reporter; };
          default = flake-utils.lib.mkApp { drv = home-reporter; };
          lint = {
            type = "app";
            program = "${checks.lint}/bin/lint";
            meta = {
              description = "biome で lint とフォーマットを検査する";
            };
          };
          typecheck = {
            type = "app";
            program = "${checks.typecheck}/bin/typecheck";
            meta = {
              description = "TypeScript の型検査を実行する";
            };
          };
          test = {
            type = "app";
            program = "${checks.test}/bin/test";
            meta = {
              description = "テストを実行する";
            };
          };
        };
      }
    )
    // {
      homeManagerModules = {
        default = homeManagerModule;
        home-reporter = homeManagerModule;
      };
      homeModules = {
        default = homeManagerModule;
        home-reporter = homeManagerModule;
      };
    };
}
