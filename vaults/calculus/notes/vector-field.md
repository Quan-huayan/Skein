# 向量场

每个点赋予一个向量；描述流体、电磁场等。

## 定义

平面向量场是映射

$$
\mathbf{F}(x,y)=P(x,y)\,\mathbf{i}+Q(x,y)\,\mathbf{j}.
$$

三维情形同理。

## 散度与旋度

$$
\nabla\cdot\mathbf{F}=\frac{\partial P}{\partial x}+\frac{\partial Q}{\partial y},
\qquad
\nabla\times\mathbf{F}=\frac{\partial Q}{\partial x}-\frac{\partial P}{\partial y}.
$$

- 散度描述“源”与“汇”：单位体积向外流出的通量。
- 旋度描述局部旋转趋势。

## 线积分与通量

沿曲线 $C$ 的环量是 $\int_C \mathbf{F}\cdot d\mathbf{r}$；穿过曲面的通量是 $\iint_S \mathbf{F}\cdot d\mathbf{S}$。

格林公式、高斯公式、斯托克斯公式把这些积分与 [[偏导数]] 联系起来，是 [[多重积分]] 与 [[向量场]] 之间的桥。
