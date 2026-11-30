<template>
  <!-- HTML 주석 문법: <!-- 와 --> 사이의 글은 화면에 보이지 않는 설명입니다. -->
  <!-- 이 화면은 머리글(헤더) 검색창에서 엔터를 누르면 열리는 "전체 게시판 검색 결과" 화면입니다. -->
  <!-- 주소 예) /search?q=주차장 -->
  <!-- 게시글 목록 화면(PostListView.vue)과 같은 class 이름(container, card, post-table 등)을 써서 모양을 똑같이 맞췄습니다. -->
  <div class="container">
    <div class="card">
      <div class="toolbar">
        <!-- {{ }} : 자바스크립트 값을 화면 글자로 보여주는 Vue 문법입니다. -->
        <!-- 예) '주차장' 검색 결과 12건 -->
        <h2>'{{ keyword }}' 검색 결과 {{ pageInfo.total }}건</h2>
      </div>

      <table class="post-table">
        <thead>
          <tr>
            <th class="center" style="width:60px">번호</th>
            <th>제목</th>
            <th class="center" style="width:80px">작성일</th>
          </tr>
        </thead>
        <tbody>
          <!-- v-if : 조건이 true일 때만 그립니다. 결과가 하나도 없으면 안내 문구를 보여줍니다. -->
          <!-- 검색어가 비어 있을 때와 결과가 없을 때 문구를 다르게 보여줍니다. (삼항연산자: 조건 ? A : B) -->
          <tr v-if="resultList.length === 0">
            <td colspan="3">
              <div class="empty-state">
                {{ keyword ? '검색 결과가 없습니다.' : '검색어를 입력하세요.' }}
              </div>
            </td>
          </tr>
          <!-- v-for : resultList 배열을 하나씩 돌면서 줄(tr)을 만듭니다. (안드로이드 RecyclerView의 onBindViewHolder와 비슷) -->
          <!-- :key="post.id" : Vue가 각 줄을 구분하는 고유 값입니다. (RecyclerView의 stableId와 비슷) -->
          <tr v-for="(post, index) in resultList" :key="post.id">
            <!-- 번호 계산: (현재 페이지 - 1) * 10 + 순서 + 1 → 2페이지 첫 글이면 11번 -->
            <td class="center text-muted">{{ (pageInfo.page - 1) * 10 + index + 1 }}</td>
            <td>
              <!-- 게시판 이름 표시 : 여러 게시판 글이 섞여 있으므로 제목 앞에 어느 게시판 글인지 보여줍니다. -->
              <!-- boardMap[post.board] : 게시판 key(예: 'maintenance')를 이름(예: '유지보수')으로 바꿉니다. -->
              <!-- || post.board : 혹시 이름을 못 찾으면 key 를 그대로 보여줍니다. -->
              <span class="badge-board">{{ boardMap[post.board] || post.board }}</span>
              <!-- @click.prevent : 클릭 시 goToPost 실행. .prevent 는 a 태그의 기본 동작(주소 # 로 이동)을 막습니다. -->
              <a class="post-title-link" href="#" @click.prevent="goToPost(post)">
                {{ post.title }}
              </a>
              <span v-if="post.comment_count > 0" class="badge-comment">{{ post.comment_count }}</span>
              <span v-if="post.file_count > 0" class="badge-file">📎{{ post.file_count }}</span>
            </td>
            <!-- "2026-05-21" → "26/05/21" 형식으로 바꿉니다. (목록 화면과 같은 방식) -->
            <!-- slice(2, 10) : 2번째~9번째 글자만 잘라냅니다. replaceAll('-', '/') : - 를 모두 / 로 바꿉니다. -->
            <td class="center text-muted">{{ post.created_at.slice(2, 10).replaceAll('-', '/') }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Pagination : 페이지 번호 버튼 컴포넌트입니다. 번호를 누르면 'go' 이벤트로 페이지 번호가 오고, loadResults 가 실행됩니다. -->
      <Pagination :pagination="pageInfo" @go="loadResults" />
    </div>
  </div>
</template>

<script setup>
// JavaScript 주석 문법: // 뒤의 글은 실행되지 않는 설명입니다.
// onMounted : 화면이 처음 그려질 때 한 번 실행됩니다. (안드로이드 onCreate()와 비슷)
// watch : 지정한 값이 바뀔 때마다 실행됩니다. (안드로이드 LiveData.observe()와 비슷)
import { onMounted, watch } from 'vue'
import Pagination from '../components/Pagination.vue'
// useSearch : 이 화면의 ViewModel 입니다. 검색 결과 데이터와 동작을 제공합니다.
import { useSearch } from '../composables/useSearch.js'
// useBoards : 게시판 key → 이름 변환용 boardMap 을 제공합니다.
import { useBoards } from '../composables/useBoards.js'

const { boardMap } = useBoards()
// { } 안의 이름은 useSearch.js 의 return 에서 내보낸 이름과 같아야 합니다.
const { keyword, resultList, pageInfo, loadResults, goToPost } = useSearch()

// 화면이 처음 열리면 1페이지 결과를 불러옵니다.
onMounted(() => loadResults(1))

// 검색 결과 화면에 있는 상태에서 머리글 검색창으로 다른 단어를 검색하면,
// 주소만 /search?q=새단어 로 바뀌고 화면(컴포넌트)은 새로 만들어지지 않아 onMounted 가 다시 실행되지 않습니다.
// 그래서 검색어(keyword)가 바뀌는 것을 지켜보다가 1페이지부터 다시 불러옵니다.
watch(keyword, () => loadResults(1))
</script>
