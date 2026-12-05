import { useEffect, useState } from 'react';

function parse(hash: string): { segments: string[]; query: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '');
  const [path, queryString = ''] = raw.split('?');
  return {
    segments: path.split('/').filter(Boolean),
    query: new URLSearchParams(queryString),
  };
}

export function useRoute(): { segments: string[]; query: URLSearchParams; navigate: (to: string) => void } {
  const [state, setState] = useState(() => parse(window.location.hash));

  useEffect(() => {
    const onChange = () => setState(parse(window.location.hash));
    window.addEventListener('hashchange', onChange);
    if (!window.location.hash) window.location.replace('#/today');
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = (to: string) => {
    const target = to.startsWith('#') ? to : `#/${to.replace(/^\//, '')}`;
    if (window.location.hash === target) setState(parse(target));
    else window.location.hash = target;
  };

  return { ...state, navigate };
}
