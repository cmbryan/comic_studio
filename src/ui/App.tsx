import { useRoute } from './router'
import { HomeScreen } from './home/HomeScreen'
import { EditorScreen } from './editor/EditorScreen'

export function App() {
  const route = useRoute()
  return route.name === 'editor' ? <EditorScreen key={route.projectId} projectId={route.projectId} /> : <HomeScreen />
}
