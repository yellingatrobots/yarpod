{
  description = "yarpod: the editor for the Yelling at Robots podcast";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "aarch64-linux"
        "x86_64-linux"
        "aarch64-darwin"
      ];
      forEachSystem = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      toolchain = pkgs: rec {
        compiler = pkgs.callPackage ./nix/blood.nix { };
        cache = pkgs.callPackage ./nix/packages.nix { inherit compiler; };
      };
    in
    {
      packages = forEachSystem (pkgs: {
        default = pkgs.callPackage ./nix/yarpod.nix (toolchain pkgs // { tests = false; });
      });

      checks = forEachSystem (pkgs: {
        editor = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
        blood = pkgs.callPackage ./nix/yarpod.nix (toolchain pkgs // { tests = true; });
      });

      apps = forEachSystem (pkgs: {
        default = {
          type = "app";
          program = nixpkgs.lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.default;
          meta.description = "The editor for the Yelling at Robots podcast";
        };
      });

      devShells = forEachSystem (
        pkgs:
        let
          inherit (toolchain pkgs) compiler;
        in
        {
          # Use Blood's clang, not the shell's host-only C hardening flags on Wasm.
          default = pkgs.mkShellNoCC {
            BLOOD = "blood"; # blood/ui/build
            packages = with pkgs; [
              compiler
              llvmPackages_21.lld
              ffmpeg
              # The reference program and the differential judges only.
              nodejs_24
              pnpm
              typescript
              oxlint
              tsgolint
              prettier
            ];
          };
        }
      );
    };
}
