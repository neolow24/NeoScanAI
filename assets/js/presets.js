        // SYSTEM_PROMPT и весовые коэффициенты перенесены строго на сервер (Supabase Edge Function smooth-service).

const PRESETS = {
            cpp_human: {
                id: 'preset_cpp_human',
                name: 'binsearch_contest.cpp',
                ext: 'cpp',
                content: `#include <bits/stdc++.h>
using namespace std;

// fix: переполнение при сумме l + r
int main() {
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);

    int n,k;
    if(!(cin>>n>>k)) return 0;

    vector<long long> a(n);
    long long mx=0, sum=0;
    for(int i=0;i<n;i++){
        cin>>a[i];
        mx=max(mx,a[i]);
        sum+=a[i];
    }

    long long l=mx, r=sum, ans=sum;
    while(l<=r){
        long long mid=l+(r-l)/2;
        int cnt=1;
        long long cur=0;
        for(int i=0;i<n;i++){
            if(cur+a[i]>mid){
                cnt++;
                cur=a[i];
            }else{
                cur+=a[i];
            }
        }
        if(cnt<=k){
            ans=mid;
            r=mid-1;
        }else{
            l=mid+1;
        }
    }

    // test output
    cout<<ans<<"\\n";
    return 0;
}`
            },
            py_ai: {
                id: 'preset_py_ai',
                name: 'max_subarray_solver.py',
                ext: 'py',
                content: `from typing import List, Tuple


def find_maximum_subarray_sum(numbers: List[int]) -> Tuple[int, int, int]:
    """
    Вычисляет максимальную сумму непрерывного подмассива с использованием алгоритма Кадане.
    Возвращает кортеж: (максимальная_сумма, начальный_индекс, конечный_индекс).
    """
    if not numbers:
        return 0, -1, -1

    # Инициализируем переменные для отслеживания текущей и максимальной суммы
    current_max_sum: int = numbers[0]
    global_max_sum: int = numbers[0]
    start_index: int = 0
    end_index: int = 0
    temp_start_index: int = 0

    # Проходим по всем элементам массива, начиная со второго элемента
    for current_index in range(1, len(numbers)):
        current_value = numbers[current_index]

        # Проверяем, выгоднее ли начать новый подмассив с текущего элемента
        if current_value > current_max_sum + current_value:
            current_max_sum = current_value
            temp_start_index = current_index
        else:
            current_max_sum += current_value

        # Обновляем глобальный максимум при необходимости
        if current_max_sum > global_max_sum:
            global_max_sum = current_max_sum
            start_index = temp_start_index
            end_index = current_index

    # Возвращаем итоговый результат вычислений
    return global_max_sum, start_index, end_index`
            },
            ai_text: {
                id: 'preset_ai_text',
                name: 'Эссе_ИИ_алгоритмы.txt',
                ext: 'txt',
                content: `В современном мире алгоритмическое мышление играет ключевую роль в подготовке специалистов цифровой экономики. Важно отметить, что для того чтобы обеспечить устойчивое развитие навыков программирования, необходимо внедрять практику решения олимпиадных задач на основе системного анализа данных.

Во-первых, изучение базовых структур данных при помощи интерактивных платформ позволяет существенно снизить порог входа для начинающих разработчиков. Во-вторых, в зависимости от уровня подготовки учащегося, адаптивные тренажеры способствуют формированию глубокого понимания вычислительной сложности. Кроме того, использование автоматизированных систем тестирования в качестве инструмента проверки открывает доступ к мгновенной обратной связи — независимо от времени суток.

Таким образом, подводя итог, можно с уверенностью сказать, что регулярная алгоритмическая практика представляет собой ключевой аспект профессионального роста. В заключение стоит подчеркнуть, что в случае если студенты систематически анализируют граничные случаи, они смогут эффективно решать сложные инженерные задачи.`
            },
            mixed: {
                id: 'preset_mixed',
                name: 'graph_bfs_hybrid.py',
                ext: 'py',
                content: `from collections import deque
from typing import Dict, List


def build_shortest_paths(adjacency_list: Dict[int, List[int]], start_node: int) -> Dict[int, int]:
    """
    Вычисляет кратчайшие расстояния от стартовой вершины в невзвешенном графе.
    Для того чтобы избежать повторного посещения вершин, используется словарь расстояний.
    """
    # Инициализируем очередь и словарь посещенных вершин
    visited_distances: Dict[int, int] = {start_node: 0}
    bfs_queue = deque([start_node])

    while bfs_queue:
        current_vertex = bfs_queue.popleft()
        for neighbor_vertex in adjacency_list.get(current_vertex, []):
            if neighbor_vertex not in visited_distances:
                visited_distances[neighbor_vertex] = visited_distances[current_vertex] + 1
                bfs_queue.append(neighbor_vertex)

    return visited_distances


# тут дописал ввод с клавиатуры вручную для задачи
n,m=map(int,input().split())
adj={i:[] for i in range(1,n+1)}
for _ in range(m):
    u,v=map(int,input().split())
    adj[u].append(v)
    adj[v].append(u)

# fix: проверить если вершины 1 нет
ans=build_shortest_paths(adj,1)
print(len(ans))`
            }
};

const PROVIDER_PRESETS = {
            openai: { endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
            openrouter: { endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' },
            gemini: { endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-3.1-flash-lite' },
            groq: { endpoint: 'https://api.groq.com/openai/v1/chat/completions', model: 'meta-llama/llama-4-scout-17b-16e-instruct' },
            custom: { endpoint: '', model: '' }
};
