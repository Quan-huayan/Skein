# 无穷小

极限为 $0$ 的变量；不是“很小的数”，而是一种趋近方式。

## 定义

若 $\lim_{x\to a}\alpha(x)=0$，则称 $\alpha$ 是 $x\to a$ 时的无穷小。

## 阶的比较

设 $\alpha,\beta$ 都是无穷小：

- $\alpha=o(\beta)$：$\alpha/\beta\to 0$，$\alpha$ 比 $\beta$ 高阶。
- $\alpha=O(\beta)$：$\alpha/\beta$ 有界。
- $\alpha\sim\beta$：$\alpha/\beta\to 1$，二者等价。

## 常用等价无穷小

当 $x\to 0$ 时，

$$
\sin x\sim x,\quad \tan x\sim x,\quad 1-\cos x\sim \frac{x^2}{2},\quad \ln(1+x)\sim x.
$$

这些替换能把 [[极限]] 的计算化繁为简，但只能在乘除结构中直接替换。

[[导数]] 的定义本身就是“函数增量与自变量增量之比的极限”，而 [[微分]] 是增量的线性主部。
