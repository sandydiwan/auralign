<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->
- Prototype screens live as raw HTML in src/screens/*.html, rendered by src/screens/ScreenView.tsx via one /$screen route (index at /); keeps the imported design pixel-faithful.
- The screen registry supplies the shared bottom menu to every screen that has one; this prevents navigation items from drifting between imported screens.
- Sample History entries are data-driven and rendered into the raw HTML shell with native details/summary disclosure; this preserves the prototype architecture while supporting accessible expansion and tested date sorting.
- Aura's prototype submission guard lives in its screen mount and checks an explicit preview allowance before submission; this keeps the exhausted-count demonstration separate from future authenticated package accounting.
