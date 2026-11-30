// JavaScript 주석 문법: // 뒤의 글은 실행되지 않는 설명입니다.
// 이 파일은 "전체 게시판 검색 결과" 화면(SearchResultView.vue)의 ViewModel입니다.
// 안드로이드의 ViewModel 클래스처럼, 화면에 보여줄 데이터(검색 결과·페이지 정보)와 동작(불러오기·글 열기)을 묶어서 제공합니다.

// ref() : 값이 바뀌면 화면도 자동으로 다시 그려지는 변수를 만듭니다. (안드로이드 LiveData와 비슷)
// computed() : 다른 값으로부터 자동 계산되는 읽기 전용 값을 만듭니다.
import { ref, computed } from 'vue'
// useRoute : 현재 주소 정보(예: /search?q=키워드)를 읽습니다. (안드로이드의 intent.getStringExtra()와 비슷)
// useRouter : 다른 화면으로 이동할 때 씁니다. (안드로이드의 startActivity()와 비슷)
import { useRoute, useRouter } from 'vue-router'
// fetchSearchResults : 서버의 /api/search 를 호출하는 Model 함수입니다. (api.js)
import { fetchSearchResults } from '../api.js'
// useToast : 화면에 잠깐 뜨는 알림 메시지를 띄웁니다.
import { useToast } from './useToast.js'

export function useSearch() {
  const route = useRoute()
  const router = useRouter()
  const { showToast } = useToast()

  // keyword : 주소의 ?q= 값이 곧 검색어입니다.
  // 검색어를 따로 변수에 저장하지 않고 주소에서 읽는 이유:
  //   새로고침하거나 뒤로가기를 해도 주소에 검색어가 남아 있어서 같은 결과를 다시 보여줄 수 있기 때문입니다.
  // || '' : ?q= 가 없으면 빈 문자열을 씁니다.
  const keyword = computed(() => (route.query.q || '').trim())

  // resultList : 화면에 보여줄 검색 결과 글 목록입니다. 처음엔 빈 배열입니다.
  const resultList = ref([])
  // pageInfo : 전체 결과 수, 현재 페이지, 총 페이지 수입니다. Pagination 컴포넌트에 그대로 넘깁니다.
  const pageInfo = ref({ total: 0, page: 1, totalPages: 0 })

  // loadResults : 서버에서 검색 결과를 불러오는 함수입니다.
  // async/await : 서버 응답처럼 시간이 걸리는 작업을 기다리는 문법입니다. (Kotlin의 suspend 함수와 비슷)
  // pageNumber = 1 : 인자를 안 넘기면 1페이지를 불러옵니다.
  async function loadResults(pageNumber = 1) {
    // 1단계: 검색어가 비어 있으면 서버에 묻지 않고 결과를 비웁니다.
    if (!keyword.value) {
      resultList.value = []
      pageInfo.value = { total: 0, page: 1, totalPages: 0 }
      return
    }
    // try/catch : 서버 통신 중 오류가 나도 화면이 멈추지 않고 catch 쪽을 실행합니다.
    try {
      // 2단계: 서버에 검색 요청을 보내고 응답을 기다립니다.
      const serverResponse = await fetchSearchResults(keyword.value, pageNumber)
      // 3단계: 서버가 오류({ error: '...' })를 돌려주면 목록을 비우고 안내 문구를 보여줍니다.
      if (serverResponse.error) {
        resultList.value = []
        pageInfo.value = { total: 0, page: 1, totalPages: 0 }
        showToast(serverResponse.error, true)
        return
      }
      // 4단계: 받은 결과를 저장합니다. 값이 바뀌므로 화면이 자동으로 다시 그려집니다.
      resultList.value = serverResponse.posts
      pageInfo.value = serverResponse.pagination
    } catch {
      // 두 번째 인자 true : 오류 스타일(빨간색)로 보여주라는 뜻입니다.
      showToast('검색 결과를 불러오지 못했습니다.', true)
    }
  }

  // goToPost : 검색 결과에서 글 제목을 누르면 그 글 보기 화면으로 이동합니다.
  // post.board 를 함께 넘기는 이유:
  //   글 보기 화면(usePostDetail.js)은 주소의 ?board= 값으로 "목록으로 돌아갈 게시판"과 "수정할 때 게시판"을 정합니다.
  //   검색 결과는 여러 게시판 글이 섞여 있으므로, 각 글이 실제로 속한 게시판을 넘겨야 합니다.
  // 백틱(``) 문자열 안의 ${...} : 변수 값을 문자열에 끼워 넣는 문법입니다. 예) /posts/5
  function goToPost(post) {
    router.push({ path: `/posts/${post.id}`, query: { board: post.board } })
  }

  // View(SearchResultView.vue)에서 쓸 수 있도록 내보냅니다. (안드로이드 ViewModel에서 LiveData를 공개하는 것과 같습니다.)
  return { keyword, resultList, pageInfo, loadResults, goToPost }
}
